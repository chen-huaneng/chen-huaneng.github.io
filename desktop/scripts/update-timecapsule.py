"""Merge dates from geotagged photos into the blog's city footprint records."""

import argparse
import json
import math
import re
import struct
from collections import Counter
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile, gettempdir
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[2]
BOUNDARY_SOURCE = 'https://geo.datav.aliyun.com/areas_v3/bound'
CITY_REGIONS = {110000, 120000, 310000, 500000, 810000, 820000}
EXIF_HEADER = b'Exif\x00\x00'


def jpeg_exif(path):
    with path.open('rb') as photo:
        if photo.read(2) != b'\xff\xd8':
            return None
        while photo.read(1) == b'\xff':
            marker = photo.read(1)
            while marker == b'\xff':
                marker = photo.read(1)
            if marker in (b'', b'\xda', b'\xd9'):
                return None
            size = int.from_bytes(photo.read(2), 'big')
            if size < 2:
                return None
            if marker == b'\xe1':
                block = photo.read(size - 2)
                if block.startswith(EXIF_HEADER):
                    return block[len(EXIF_HEADER):]
            else:
                photo.seek(size - 2, 1)


def chunked_exif(path):
    png = path.suffix.lower() == '.png'
    with path.open('rb') as photo:
        header = photo.read(8 if png else 12)
        if png and header != b'\x89PNG\r\n\x1a\n':
            return None
        if not png and (header[:4] != b'RIFF' or header[8:] != b'WEBP'):
            return None
        while len(chunk := photo.read(8)) == 8:
            if png:
                size, kind = struct.unpack('>I4s', chunk)
            else:
                kind, size = struct.unpack('<4sI', chunk)
            if kind == (b'eXIf' if png else b'EXIF'):
                if size > 1024 * 1024:
                    return None
                return photo.read(size).removeprefix(EXIF_HEADER)
            if kind == b'IEND':
                return None
            photo.seek(size + (4 if png else size % 2), 1)
    return None


def photo_location(path):
    extension = path.suffix.lower()
    tiff = jpeg_exif(path) if extension in ('.jpg', '.jpeg') else chunked_exif(path)
    if not tiff or tiff[:2] not in (b'II', b'MM'):
        return None
    byte_order = '<' if tiff[:2] == b'II' else '>'

    def read(fmt, offset):
        return struct.unpack_from(byte_order + fmt, tiff, offset)

    def directory(offset):
        count, = read('H', offset)
        return {read('H', entry)[0]: entry for entry in range(offset + 2, offset + 2 + 12 * count, 12)}

    def offset(entry):
        return read('I', entry + 8)[0]

    def coordinate(ref, value, directions):
        hemisphere = tiff[gps[ref] + 8:gps[ref] + 9]
        if hemisphere not in directions:
            raise ValueError('Unknown GPS direction')
        deg_n, deg_d, min_n, min_d, sec_n, sec_d = read('IIIIII', offset(gps[value]))
        degrees = deg_n / deg_d + min_n / min_d / 60 + sec_n / sec_d / 3600
        return -degrees if hemisphere == directions[1] else degrees

    try:
        main = directory(read('I', 4)[0])
        if 0x8825 not in main:
            return None
        gps = directory(offset(main[0x8825]))
        lat = coordinate(1, 2, (b'N', b'S'))
        lon = coordinate(3, 4, (b'E', b'W'))
    except (struct.error, KeyError, ValueError, ZeroDivisionError):
        return None
    if abs(lat) > 90 or abs(lon) > 180 or (lat, lon) == (0, 0):
        return None

    taken = None
    try:
        exif = directory(offset(main[0x8769]))
        stamp = offset(exif[0x9003])
        taken = date.fromisoformat(tiff[stamp:stamp + 10].decode('ascii').replace(':', '-'))
    except (struct.error, KeyError, ValueError):
        match = re.search(r'(?<!\d)(20\d{6})(?!\d)', path.stem)
        if match:
            try:
                taken = date.fromisoformat(match[1])
            except ValueError:
                pass
    return lon, lat, taken


def map_coordinates(lon, lat):
    """Convert photo WGS84 coordinates to the DataV boundary coordinates (GCJ-02)."""
    x, y = lon - 105, lat - 35
    common = (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
    dlat = -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*math.sqrt(abs(x)) + common
    dlat += (20*math.sin(y*math.pi) + 40*math.sin(y*math.pi/3)) * 2 / 3
    dlat += (160*math.sin(y*math.pi/12) + 320*math.sin(y*math.pi/30)) * 2 / 3
    dlon = 300 + x + 2*y + .1*x*x + .1*x*y + .1*math.sqrt(abs(x)) + common
    dlon += (20*math.sin(x*math.pi) + 40*math.sin(x*math.pi/3)) * 2 / 3
    dlon += (150*math.sin(x*math.pi/12) + 300*math.sin(x*math.pi/30)) * 2 / 3
    radians = math.radians(lat)
    eccentricity = .006693421622965943
    magic = 1 - eccentricity * math.sin(radians) ** 2
    radius = 6378245
    return (
        lon + math.degrees(dlon * math.sqrt(magic) / (radius * math.cos(radians))),
        lat + math.degrees(dlat * magic ** 1.5 / (radius * (1 - eccentricity))),
    )


def contains(ring, lon, lat):
    inside = False
    x1, y1 = ring[-1]
    for x2, y2 in ring:
        if (y1 > lat) != (y2 > lat) and lon < x1 + (x2 - x1) * (lat - y1) / (y2 - y1):
            inside = not inside
        x1, y1 = x2, y2
    return inside


class CityBoundaries:
    def __init__(self, cache):
        self.cache = cache
        self.regions = {}
        cache.mkdir(parents=True, exist_ok=True)

    def children(self, code):
        if code not in self.regions:
            file = self.cache / f'{code}.json'
            if not file.exists():
                with urlopen(f'{BOUNDARY_SOURCE}/{code}_full.json', timeout=20) as response:
                    payload = response.read()
                json.loads(payload)
                file.write_bytes(payload)
            candidates = []
            for feature in json.loads(file.read_bytes())['features']:
                props, geometry = feature['properties'], feature['geometry']
                if not props.get('center'):
                    continue
                polygons = geometry['coordinates']
                if geometry['type'] == 'Polygon':
                    polygons = [polygons]
                for outer, *holes in polygons:
                    xs, ys = zip(*outer)
                    candidates.append((min(xs), min(ys), max(xs), max(ys), outer, holes, props))
            self.regions[code] = candidates
        return self.regions[code]

    def find(self, code, lon, lat):
        for west, south, east, north, outer, holes, props in self.children(code):
            if west <= lon <= east and south <= lat <= north and contains(outer, lon, lat):
                if not any(contains(hole, lon, lat) for hole in holes):
                    return props
        return None

    def city(self, lon, lat):
        if not (72 <= lon <= 136 and 17 <= lat <= 54):
            return None
        points = (map_coordinates(lon, lat), (lon, lat))
        for x, y in points:
            province = self.find(100000, x, y)
            if not province:
                continue
            if province['adcode'] in CITY_REGIONS:
                return province
            city = self.find(province['adcode'], x, y)
            if city:
                return city

        # The national outline omits some coastal areas present in the city files.
        candidates = {
            props['adcode'] for west, south, east, north, _, _, props in self.children(100000)
            if west - .05 <= lon <= east + .05 and south - .05 <= lat <= north + .05
            and props['adcode'] not in CITY_REGIONS
        }
        for code in sorted(candidates, key=lambda code: (code not in self.regions, code)):
            for x, y in points:
                city = self.find(code, x, y)
                if city:
                    return city
        return None


def update(cache):
    target = ROOT / 'data/timecapsule.json'
    records = json.loads(target.read_text(encoding='utf-8')) if target.exists() else []
    cities = {str(city['id']): city for city in records}
    boundaries = CityBoundaries(cache)
    counts = Counter()
    new_dates = 0
    for path in sorted((ROOT / 'content/timecapsule/images').iterdir()):
        if not path.is_file() or path.suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp'):
            continue
        location = photo_location(path)
        if location is None:
            counts['missing GPS'] += 1
            continue
        lon, lat, taken = location
        if taken is None:
            counts['missing date'] += 1
            continue
        city = boundaries.city(lon, lat)
        if city is None:
            counts['city not found'] += 1
            continue
        code = str(city['adcode'])
        cx, cy = city['center']
        x, y = map_coordinates(cx, cy)
        record = cities.setdefault(code, {
            'id': code,
            'name': city['name'],
            'lat': round(2 * cy - y, 2),
            'lon': round(2 * cx - x, 2),
            'dates': [],
        })
        day = taken.isoformat()
        if day not in record['dates']:
            record['dates'] = sorted([*record['dates'], day], reverse=True)
            new_dates += 1
        counts['matched photos'] += 1
    if new_dates:
        output = sorted(cities.values(), key=lambda city: (max(city['dates'], default=''), city['name']), reverse=True)
        with NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n', dir=target.parent, delete=False) as pending:
            temp_path = Path(pending.name)
        try:
            temp_path.write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
            temp_path.replace(target)
        finally:
            temp_path.unlink(missing_ok=True)
    return {'newDates': new_dates, 'cities': len(cities), **counts}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path(gettempdir()) / 'blog-city-boundaries')
    print(json.dumps(update(parser.parse_args().cache)))
