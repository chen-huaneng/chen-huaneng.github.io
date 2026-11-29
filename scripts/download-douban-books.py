"""获取豆瓣书目和封面，并写入或补全 data/books.yaml。

书目参数可以是豆瓣图书条目链接、数字条目 ID 或 ISBN，可一次提供多个。
默认只把抓取结果打印到标准输出（YAML 片段），不修改任何文件。

模式：
  --add     将新条目追加到 data/books.yaml，已存在的条目（按豆瓣链接或
            ISBN 判断）会自动跳过。
  --update  补全已有条目的空白字段和缺失封面；省略书目参数时处理全书单。
            需要 ruamel.yaml：python -m pip install ruamel.yaml

封面保存到 content/books/covers/，文件名优先使用 ISBN，否则使用豆瓣条目 ID。
--status 和 --year 只对新增条目生效；--update 会保留书单中原有的值。
"""

import argparse
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from io import StringIO
import json
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
from urllib.error import URLError
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
BOOKS_FILE = ROOT / "data" / "books.yaml"
COVER_DIR = ROOT / "content" / "books" / "covers"
DOUBAN = "https://book.douban.com"
SUBJECT_URL = re.compile(r"https?://book\.douban\.com/subject/([0-9]+)/?(?:[?#].*)?")
ISBN = re.compile(r"(?:[0-9]{13}|[0-9]{9}[0-9X])")
FIELDS = {
    "作者": "author", "译者": "translator", "出版社": "publisher", "ISBN": "isbn",
    "副标题": "subtitle", "原作名": "original_title",
}


class BookPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta = {}
        self.details = {}
        self.rating = {}
        self.info_depth = 0
        self.row = []
        self.rating_tag = None

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        prop = attrs.get("property")
        if tag == "meta" and prop and attrs.get("content"):
            self.meta.setdefault(prop, []).append(attrs["content"])
        if tag == "div" and (self.info_depth or attrs.get("id") == "info"):
            self.info_depth += 1
        if self.info_depth and tag == "br":
            self.save_row()
        if prop in ("v:average", "v:votes"):
            self.rating_tag = tag, prop

    def handle_endtag(self, tag):
        if self.info_depth and tag == "div":
            self.info_depth -= 1
            if not self.info_depth:
                self.save_row()
        if self.rating_tag and self.rating_tag[0] == tag:
            self.rating_tag = None

    def handle_data(self, data):
        if self.info_depth:
            self.row.append(data)
        if self.rating_tag:
            prop = self.rating_tag[1]
            self.rating[prop] = self.rating.get(prop, "") + data

    def save_row(self):
        line = " ".join("".join(self.row).split())
        self.row.clear()
        label, _, value = line.replace("：", ":", 1).partition(":")
        if label.strip() in FIELDS and value.strip():
            self.details[FIELDS[label.strip()]] = value.strip()

    def first_meta(self, key):
        return next(iter(self.meta.get(key, [])), "").strip()


def normalize_isbn(value):
    return re.sub(r"[\s-]+", "", str(value)).upper()


def isbn13(value):
    value = normalize_isbn(value)
    if not ISBN.fullmatch(value):
        return ""
    if len(value) == 13:
        return value
    digits = "978" + value[:9]
    checksum = sum(int(digit) * weight for digit, weight in zip(digits, [1, 3] * 6))
    return digits + str(-checksum % 10)


def subject_id(url):
    match = SUBJECT_URL.fullmatch(str(url).strip())
    return match[1] if match else ""


def lookup_url(identifier):
    identifier = identifier.strip()
    subject = subject_id(identifier)
    if subject:
        return f"{DOUBAN}/subject/{subject}/", ""
    isbn = normalize_isbn(identifier)
    if ISBN.fullmatch(isbn):
        return f"{DOUBAN}/isbn/{isbn}/", isbn
    if re.fullmatch(r"[0-9]+", identifier):
        return f"{DOUBAN}/subject/{identifier}/", ""
    raise ValueError("请输入豆瓣图书条目链接、数字条目 ID 或 ISBN。")


def missing(value):
    return value is None or isinstance(value, str) and not value.strip()


def fetch(url, limit, referer=None):
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/120.0.0.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Accept-Encoding": "gzip, deflate, br",
        "Referer": referer or "https://book.douban.com/",
        "Connection": "keep-alive",
        "Upgrade-Insecure-Requests": "1",
    }
    if referer:
        headers["Referer"] = referer
    with urlopen(Request(url, headers=headers), timeout=15) as response:
        data = response.read(limit + 1)
        if len(data) > limit:
            raise ValueError("豆瓣响应大小超过限制。")
        return data, response.geturl()


def fetch_book(identifier, year, status):
    url, isbn = lookup_url(identifier)
    html, final_url = fetch(url, 2_000_000, referer="https://book.douban.com/")
    page = BookPage()
    page.feed(html.decode("utf-8"))
    page.close()

    title = page.first_meta("og:title")
    canonical_id = subject_id(page.first_meta("og:url")) or subject_id(final_url)
    if page.first_meta("og:type") != "book" or not title or not canonical_id:
        raise ValueError("未取得豆瓣图书条目。若通过 ISBN 查询，请试用该版本的条目链接。")
    book = {"title": title, "year": year, "status": status, **page.details}
    if not book.get("author") and page.meta.get("book:author"):
        book["author"] = " / ".join(page.meta["book:author"])
    actual_isbn = normalize_isbn(page.first_meta("book:isbn") or book.get("isbn", ""))
    if isbn and isbn13(isbn) != isbn13(actual_isbn):
        raise ValueError("豆瓣条目的 ISBN 与输入不一致。请核对版本后提供条目链接。")
    if actual_isbn:
        book["isbn"] = actual_isbn
    book["douban"] = f"{DOUBAN}/subject/{canonical_id}/"

    score = page.rating.get("v:average", "").strip()
    votes = page.rating.get("v:votes", "").strip().replace(",", "")
    if re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", score) and 0 < float(score) <= 10:
        book["douban_rating"] = float(score)
        if votes.isdecimal() and int(votes) > 0:
            book["douban_rating_count"] = int(votes)
    return book, page.first_meta("og:image")


def write_atomic(path, data):
    with NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        temporary_path = Path(temporary.name)
        try:
            temporary.write(data)
            temporary.close()
            temporary_path.replace(path)
        finally:
            temporary.close()
            temporary_path.unlink(missing_ok=True)


def cover_extension(data):
    if data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b"IEND\xaeB`\x82"):
        return "png"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "webp"
    raise ValueError("返回的封面不是有效的 JPG、PNG 或 WebP 文件。")


def cover_stem(book):
    return isbn13(book.get("isbn", "")) or f"douban-{subject_id(book['douban'])}"


def save_cover(book, url):
    filename = cover_stem(book)
    for extension in ("jpg", "png", "webp"):
        existing = COVER_DIR / f"{filename}.{extension}"
        if existing.is_file():
            return f"covers/{existing.name}"

    if not re.fullmatch(r"https://img[0-9]+\.doubanio\.com/view/subject/[a-z]/public/[^/?#]+", url):
        raise ValueError("该版本没有可下载的豆瓣封面。")
    medium = re.sub(r"/subject/[a-z]/", "/subject/m/", url)
    try:
        data, _ = fetch(medium, 4_000_000, book["douban"])
        extension = cover_extension(data)
    except (ValueError, URLError, TimeoutError):
        if medium == url:
            raise
        data, _ = fetch(url, 4_000_000, book["douban"])
        extension = cover_extension(data)
    target = COVER_DIR / f"{filename}.{extension}"
    COVER_DIR.mkdir(parents=True, exist_ok=True)
    write_atomic(target, data)
    return f"covers/{target.name}"


def yaml_entry(book):
    lines = [
        f"{'- ' if index == 0 else '  '}{key}: {json.dumps(value, ensure_ascii=False)}"
        for index, (key, value) in enumerate(book.items())
    ]
    return "\n".join(lines)


def book_keys(data):
    keys = set()
    fields = re.findall(r"""(?m)^[ \t]+(douban|isbn):[ \t]*['"]?([^'"#\r\n]+)""", data)
    for field, value in fields:
        value = value.strip()
        keys.add(subject_id(value) if field == "douban" else isbn13(value))
    return keys - {""}


def write_book_list(original, updated):
    lock = BOOKS_FILE.with_suffix(".yaml.lock")
    with lock.open("xb"):
        pass
    try:
        current = BOOKS_FILE.read_bytes() if BOOKS_FILE.exists() else b""
        if current != original:
            raise ValueError("抓取期间书单已被修改，请重新执行命令。")
        write_atomic(BOOKS_FILE, updated)
    finally:
        lock.unlink()


def update_books(args):
    try:
        from ruamel.yaml import YAML
        from ruamel.yaml.error import YAMLError
    except ImportError:
        print("首次使用 --update 请安装依赖：python -m pip install ruamel.yaml", file=sys.stderr)
        return 1

    yaml = YAML()
    yaml.preserve_quotes = True
    original = BOOKS_FILE.read_bytes()
    try:
        entries = yaml.load(original.decode("utf-8-sig"))
    except YAMLError as error:
        raise ValueError(f"书单 YAML 无法读取：{error}") from error
    if not isinstance(entries, list) or any(not isinstance(entry, dict) for entry in entries):
        raise ValueError("data/books.yaml 应包含书目列表。")

    requested = set()
    for value in args.books:
        url, isbn = lookup_url(value)
        requested.add(f"{DOUBAN}/isbn/{isbn13(isbn)}/" if isbn else url)
    unmatched = set(requested)
    changed = 0
    skipped = 0
    failed = 0
    for entry in entries:
        isbn = isbn13(entry.get("isbn", ""))
        subject = subject_id(entry.get("douban", ""))
        selectors = set()
        if isbn:
            selectors.add(f"{DOUBAN}/isbn/{isbn}/")
        if subject:
            selectors.add(f"{DOUBAN}/subject/{subject}/")
        matched = requested & selectors
        if requested and not matched:
            continue
        unmatched.difference_update(matched)
        if not selectors:
            skipped += 1
            continue
        link = f"{DOUBAN}/subject/{subject}/" if subject else isbn
        label = entry.get("title") or link
        try:
            fetched, image_url = fetch_book(link, None, None)
            fetched_isbn = isbn13(fetched.get("isbn", ""))
            if isbn and fetched_isbn and isbn != fetched_isbn:
                raise ValueError("书单 ISBN 与豆瓣条目的 ISBN 不一致，请核对版本。")
        except (ValueError, OSError) as error:
            print(f"{label}：{error}", file=sys.stderr)
            failed += 1
            continue

        additions = {
            key: value for key, value in fetched.items()
            if key not in ("year", "status") and missing(entry.get(key))
        }
        cover = entry.get("cover")
        managed = {f"covers/{cover_stem(fetched)}.{ext}" for ext in ("jpg", "png", "webp")}
        missing_cover = isinstance(cover, str) and cover in managed and not (COVER_DIR / Path(cover).name).is_file()
        if not args.no_cover and (missing(cover) or missing_cover):
            try:
                saved = save_cover(fetched, image_url)
                if saved != cover:
                    additions["cover"] = saved
                elif missing_cover:
                    print(f"已恢复封面：{label}", file=sys.stderr)
            except (ValueError, OSError) as error:
                print(f"{label}的封面获取失败：{error}", file=sys.stderr)
                failed += 1
        if additions:
            entry.update(additions)
            changed += 1
            print(f"已补全 {label}：{', '.join(additions)}", file=sys.stderr)

    if changed:
        output = StringIO()
        if original.startswith(b"\xef\xbb\xbf"):
            output.write("\ufeff")
        yaml.line_break = "\r\n" if b"\r\n" in original else "\n"
        yaml.dump(entries, output)
        write_book_list(original, output.getvalue().encode("utf-8"))
    for url in sorted(unmatched):
        print(f"书单没有匹配的条目：{url}", file=sys.stderr)
    print(f"补全 {changed} 条记录，{skipped} 条缺少 ISBN 或豆瓣链接，{failed} 项获取失败。", file=sys.stderr)
    return int(bool(failed or unmatched))


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""示例：
  # 仅预览 YAML 片段，不写入文件
  python scripts/download-douban-books.py 9787506365437

  # 按 ISBN 新增一条（写入书单并下载封面）
  python scripts/download-douban-books.py 9787506365437 --add

  # 一次新增多条，并指定状态和分组年份
  python scripts/download-douban-books.py 9787506365437 1084336 \\
      --add --status reading --year 2024

  # 用豆瓣条目链接新增，但不下载封面
  python scripts/download-douban-books.py https://book.douban.com/subject/1084336/ \\
      --add --no-cover

  # 补全全书单的空白字段和缺失封面
  python scripts/download-douban-books.py --update

  # 只补全指定书目
  python scripts/download-douban-books.py 9787506365437 --update
""",
    )
    parser.add_argument(
        "books", nargs="*",
        help="豆瓣条目链接、条目 ID 或 ISBN，可一次输入多个；使用 --update 时可省略",
    )
    parser.add_argument(
        "--status", choices=("read", "reading", "want"), default="want",
        help="新增书目的状态，默认 want（想读）",
    )
    parser.add_argument(
        "--year", type=int,
        default=datetime.now(timezone(timedelta(hours=8))).year,
        help="新增书目的分组年份，默认当年",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--add", action="store_true",
        help="将新条目追加到 data/books.yaml",
    )
    mode.add_argument(
        "--update", action="store_true",
        help="补全已有条目的空白字段和缺失封面；省略书目参数时处理全书单",
    )
    parser.add_argument(
        "--no-cover", action="store_true",
        help="仅获取书目信息，不下载封面",
    )
    args = parser.parse_args()
    if args.update:
        try:
            return update_books(args)
        except (ValueError, OSError) as error:
            print(f"无法更新书单：{error}", file=sys.stderr)
            return 1
    if not args.books:
        parser.error("请指定书目，或使用 --update 补全全书单。")
    if not 1000 <= args.year <= 9999:
        parser.error("--year 必须是四位年份")

    original = BOOKS_FILE.read_bytes() if args.add and BOOKS_FILE.exists() else b""
    known = book_keys(original.decode("utf-8-sig"))
    entries = []
    failed = False
    for identifier in dict.fromkeys(args.books):
        try:
            book, cover_url = fetch_book(identifier, args.year, args.status)
        except (ValueError, OSError) as error:
            print(f"{identifier}：{error}", file=sys.stderr)
            failed = True
            continue
        keys = {subject_id(book["douban"]), isbn13(book.get("isbn", ""))} - {""}
        if keys & known:
            print(f"已跳过已有条目：{book['title']}", file=sys.stderr)
            continue
        if not args.no_cover:
            try:
                book["cover"] = save_cover(book, cover_url)
            except (ValueError, OSError) as error:
                print(f"{book['title']}的封面获取失败：{error}", file=sys.stderr)
                failed = True
        entries.append(yaml_entry(book))
        known.update(keys)

    if entries:
        output = "\n\n".join(entries) + "\n"
        if args.add:
            try:
                prefix = original.rstrip(b"\r\n") + b"\n\n" if original else b""
                write_book_list(original, prefix + output.encode("utf-8"))
            except (ValueError, OSError) as error:
                print(f"无法写入书单：{error}", file=sys.stderr)
                print(output, end="")
                return 1
            print(f"已添加 {len(entries)} 条记录到 data/books.yaml。", file=sys.stderr)
        else:
            print(output, end="")
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
