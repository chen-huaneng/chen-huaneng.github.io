"""Download steam_app_id entries from data/games.yaml, or the IDs on the command line."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
from urllib.error import URLError
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[2]
IMAGE_DIR = ROOT / "content" / "games" / "covers"
STORE = "https://store.steampowered.com/api/appdetails"
CDN = "https://cdn.akamai.steamstatic.com/steam/apps"


def configured_ids():
    data = (ROOT / "data/games.yaml").read_text(encoding="utf-8-sig")
    ids = re.findall(r"""(?m)^[ \t]+steam_app_id:[ \t]*(['"]?)([0-9]+)\1[ \t]*(?:#[^\r\n]*)?$""", data)
    return list(dict.fromkeys(app_id for _, app_id in ids))


def store_header(app_id):
    try:
        with urlopen(f"{STORE}?appids={app_id}", timeout=10) as response:
            data = json.load(response).get(app_id, {}).get("data") or {}
    except (URLError, TimeoutError, ValueError):
        return None
    return data.get("header_image")


def download_image(target, urls):
    for url in dict.fromkeys(urls):
        if not url or not url.startswith("https://"):
            continue
        try:
            with urlopen(url, timeout=12) as response:
                content = response.read()
        except (URLError, TimeoutError):
            continue
        if not (content.startswith(b"\xff\xd8\xff") and content.endswith(b"\xff\xd9")):
            continue
        temporary = target.with_suffix(".jpg.tmp")
        temporary.write_bytes(content)
        temporary.replace(target)
        print(f"已保存：{target.name}", flush=True)
        return True
    print(f"无法下载：{target.name}", flush=True)
    return False


def download_game(app_id):
    cdn = f"{CDN}/{app_id}"
    header = IMAGE_DIR / f"{app_id}-header.jpg"
    poster = IMAGE_DIR / f"{app_id}-poster.jpg"
    header_ok = header.is_file() or download_image(
        header, [store_header(app_id), f"{cdn}/header.jpg"],
    )
    poster_ok = poster.is_file() or download_image(
        poster, [f"{cdn}/library_600x900_2x.jpg", f"{cdn}/library_600x900.jpg"],
    )
    return header_ok and poster_ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app_ids", nargs="*", help="Steam App IDs; omit to read data/games.yaml")
    args = parser.parse_args()
    ids = list(dict.fromkeys(args.app_ids)) if args.app_ids else configured_ids()
    if not ids or any(not re.fullmatch(r"[0-9]+", app_id) for app_id in ids):
        parser.error("Steam App IDs must be numeric")
    IMAGE_DIR.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as executor:
        results = list(executor.map(download_game, ids))
    print(f"{sum(results)} / {len(ids)} 个游戏的横版和竖版图片已齐备。")
    return 0 if all(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
