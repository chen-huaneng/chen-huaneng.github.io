from collections import Counter
from html.parser import HTMLParser

from fontTools import subset
from fontTools.ttLib import TTFont


class PageText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.body = False
        self.code = 0
        self.hidden = 0
        self.counts = Counter()

    def handle_starttag(self, tag, attrs):
        if tag == "body":
            self.body = True
        if tag in ("pre", "code"):
            self.code += 1
        if tag in ("svg", "script", "style", "noscript"):
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag == "body":
            self.body = False
        if tag in ("pre", "code"):
            self.code -= 1
        if tag in ("svg", "script", "style", "noscript"):
            self.hidden -= 1

    def handle_data(self, text):
        if self.body and not self.hidden and self.code > 0:
            self.counts.update(ord(character) for character in text if character.isprintable())


def css_ranges(codepoints):
    ranges = []
    for codepoint in sorted(codepoints):
        if ranges and codepoint == ranges[-1][1] + 1:
            ranges[-1][1] = codepoint
        else:
            ranges.append([codepoint, codepoint])
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in ranges)


def css_face(family, directory, filename, codepoints):
    return (
        '@font-face {\n'
        f'    font-family: "{family}";\n'
        f'    src: url("../../fonts/{directory}/{filename}") format("woff2");\n'
        '    font-style: normal;\n'
        '    font-weight: 400;\n'
        '    font-display: swap;\n'
        f'    unicode-range: {css_ranges(codepoints)};\n'
        '}'
    )


def subset_font(font, codepoints, options):
    splitter = subset.Subsetter(options=options)
    splitter.populate(unicodes=codepoints)
    splitter.subset(font)


def write_font(font, destination):
    font.flavor = "woff2"
    font.recalcTimestamp = False
    font.save(destination)


def prepare_maple(source, output, css, version, pages):
    parser = PageText()
    for page in (pages / "posts").rglob("index.html"):
        parser.feed(page.read_text(encoding="utf-8"))
    with TTFont(source) as original:
        if original["name"].getDebugName(1) != "Maple Mono NF CN":
            raise ValueError("下载文件并非 Maple Mono NF CN Regular。")
        coverage = set(original.getBestCmap())
    if not set(map(ord, "A中文\uE0A0")) <= coverage:
        raise ValueError("Maple Mono 字体缺少拉丁、中文或 Nerd Font 字形。")
    latin = coverage.intersection(range(0x250))
    non_latin = coverage - latin
    common = set([cp for cp, _ in parser.counts.most_common() if cp in non_latin][:400])
    remaining = sorted(coverage - latin - common)
    shards = [("latin", latin), ("common", common)]
    shards.extend((f"extra-{index // 1024 + 1:02}", set(remaining[index:index + 1024]))
                  for index in range(0, len(remaining), 1024))
    options = subset.Options()
    options.hinting = False
    options.name_IDs = ["*"]
    options.drop_tables += ["meta"]
    output.mkdir()
    rules = [f"/* Maple Mono NF CN {version} Regular. See the accompanying OFL. */"]
    for name, codepoints in shards:
        if not codepoints:
            continue
        filename = f"{name}.woff2"
        with TTFont(source) as font:
            subset_font(font, codepoints, options)
            write_font(font, output / filename)
        rules.append(css_face("Maple Mono NF CN", output.name, filename, codepoints))
    css.write_text("\n\n".join(rules) + "\n", encoding="utf-8")
