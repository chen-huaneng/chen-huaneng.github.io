from __future__ import annotations

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import quote
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zipfile import ZipFile


@dataclass(frozen=True)
class Dependency:
    name: str
    group: str
    source: str
    file: str
    pattern: str
    registry: str
    package: str
    strategy: str = "cdn"
    major: int | None = None
    # Each versioned asset is fetched before changing its reference.
    assets: tuple[str, ...] = ()


GITHUB = "https://github.com/"
NPM = "https://www.npmjs.com/package/"
HEAD = "layouts/partials/head.html"
EXTEND_HEAD = "layouts/partials/extend_head.html"
WORKFLOW = ".github/workflows/hugo.yaml"
GALLERY = "github.com/mfg92/hugo-shortcode-gallery"
CATALOG = {
    "wenkai": Dependency("霞鹜文楷 Screen", "字体", NPM + "lxgw-wenkai-screen-web", HEAD,
                         r'fonts/wenkai-screen-([^/]+)/critical\.woff2', "npm", "lxgw-wenkai-screen-web", "wenkai"),
    "maple": Dependency("Maple Mono NF CN", "字体", GITHUB + "subframe7536/Maple-font/releases", HEAD,
                        r'fonts/maple-mono-nf-cn-([^/]+)/latin\.woff2', "github", "subframe7536/Maple-font", "maple"),
    "sourcehan": Dependency("思源黑体 CN", "字体", GITHUB + "adobe-fonts/source-han-sans/releases",
                            "assets/css/extended/typography.css", r'fonts/source-han-sans-cn-([^/]+)/',
                            "source-han", "adobe-fonts/source-han-sans", "manual"),
    "fontawesome": Dependency("Font Awesome", "页面组件", NPM + "@fortawesome/fontawesome-free", EXTEND_HEAD,
                              r'font-awesome/([^/]+)/css/all\.min\.css', "npm", "@fortawesome/fontawesome-free", major=7,
                              assets=("https://cdnjs.cloudflare.com/ajax/libs/font-awesome/{version}/css/all.min.css",)),
    "fancybox": Dependency("Fancybox", "页面组件", NPM + "@fancyapps/ui", EXTEND_HEAD,
                           r'(?:fancybox|@fancyapps/ui)@([^/]+)/dist/(?:jquery\.fancybox\.min\.(?:css|js)|fancybox/fancybox\.(?:css|umd\.js))',
                           "npm", "@fancyapps/ui", major=3,
                           assets=tuple("https://cdn.jsdelivr.net/gh/fancyapps/fancybox@{version}/dist/jquery.fancybox.min." + ext
                                        for ext in ("css", "js"))),
    "swiper": Dependency("Swiper", "页面组件", NPM + "swiper", "layouts/shortcodes/imgloop.html",
                         r'(?:Swiper/|swiper@)([^/]+)/(?:css/swiper\.min\.css|js/swiper\.min\.js|swiper-bundle\.min\.(?:css|js))', "npm", "swiper", major=3,
                         assets=tuple("https://cdnjs.cloudflare.com/ajax/libs/Swiper/{version}/" + ext + "/swiper.min." + ext
                                      for ext in ("css", "js"))),
    "mathjax": Dependency("MathJax", "页面组件", NPM + "mathjax", "layouts/partials/mathjax.html",
                          r'mathjax@([^/]+)/(?:es5/tex-chtml|tex-mml-chtml)\.js', "npm", "mathjax", major=3,
                          assets=("https://cdn.jsdelivr.net/npm/mathjax@{version}/es5/tex-chtml.js",)),
    "maplibre": Dependency("MapLibre GL JS", "页面组件", NPM + "maplibre-gl", "layouts/timecapsule.html",
                           r'maplibre-gl@([^/]+)/dist/maplibre-gl\.(?:css|js)', "npm", "maplibre-gl", major=5,
                           assets=tuple("https://cdn.jsdelivr.net/npm/maplibre-gl@{version}/dist/maplibre-gl." + ext
                                        for ext in ("css", "js"))),
    "pdfjs": Dependency("PDF.js", "页面组件", GITHUB + "mozilla/pdf.js/releases", "static/js/pdfjs/build/pdf.mjs",
                        r'pdfjsVersion = ([0-9.]+)', "github", "mozilla/pdf.js", "pdfjs", major=5),
    "gallery": Dependency("Hugo Shortcode Gallery", "主题与模块", GITHUB + "mfg92/hugo-shortcode-gallery/tags", "go.mod",
                          rf'{re.escape(GALLERY)}\s+v([0-9.]+)', "go", GALLERY, "go", major=1),
    "papermod": Dependency("PaperMod", "主题与模块", GITHUB + "adityatelange/hugo-PaperMod/releases", "themes/PaperMod", "",
                           "github", "adityatelange/hugo-PaperMod", "theme"),
    "fuse": Dependency("Fuse.js", "主题与模块", GITHUB + "krisk/Fuse/releases",
                       "themes/PaperMod/assets/js/fuse.basic.min.js", r'Fuse\.js v([0-9.]+)',
                       "", "", "bundled"),
    "hugo": Dependency("Hugo", "部署工具", GITHUB + "gohugoio/hugo/releases", WORKFLOW,
                       r"""(?m)^[ \t]+HUGO_VERSION:[ \t]*['"]?([0-9.]+)""", "github", "gohugoio/hugo", "pin", major=0),
    "go": Dependency("Go", "部署工具", "https://go.dev/dl/", WORKFLOW,
                     r"""(?m)^[ \t]+GO_VERSION:[ \t]*['"]?([0-9.]+)""", "go-toolchain", "go", "pin", major=1),
    "node": Dependency("Node.js", "部署工具", "https://nodejs.org/en/download", WORKFLOW,
                       r"""(?m)^[ \t]+NODE_VERSION:[ \t]*['"]?([0-9.]+)""", "node-toolchain", "node", "pin", major=22),
}

USAGE = {
    "wenkai": "站点基础字体，由管理器生成本地 WOFF2 子集",
    "maple": "代码块与行内代码，由管理器生成本地 WOFF2 子集",
    "sourcehan": "文章正文排版，手动替换 static/fonts 中的地区子集、许可证和 CSS 引用",
    "fontawesome": "页脚、社交链接和站点图标",
    "fancybox": "文章与相册的图片灯箱",
    "swiper": "文章图片轮播",
    "mathjax": "文章中的 LaTeX 公式",
    "maplibre": "时光胶囊地图，更新时重新计算资源完整性校验值",
    "pdfjs": "文章内嵌 PDF 阅读器",
    "gallery": "相册短代码，由 Hugo Modules 加载",
    "papermod": "站点主题，可更新到发行标签或同步子模块远程分支",
    "fuse": "站内搜索，由 PaperMod 提供，随主题更新",
    "hugo": "GitHub Pages 构建工具，更新后使用本机 Hugo 验证",
    "go": "GitHub Pages 构建环境，用于解析 Hugo 模块",
    "node": "GitHub Pages 构建环境中的 Node.js",
}

ACTION_USE = re.compile(
    r"""(?m)^\s*(?:-\s+)?uses:\s*['"]?([\w.-]+/[\w.-]+)((?:/[\w.-]+)*)@([^'"#\s]+)"""
)

UNVERSIONED = (
    ("gallery-external", "相册外链脚本", "https://immmmm.com/", "相册瀑布流、图片状态和预览脚本使用的是无版本 URL。"),
    ("openfreemap", "OpenFreeMap", "https://openfreemap.org/", "地图瓦片和样式由服务端提供，无本地版本。"),
    ("embeds", "外部嵌入服务", "", "Steam、Bilibili、YouTube 等在线嵌入由服务商更新。"),
)
VERSION = re.compile(r"v?(\d+(?:\.\d+){0,2})\Z")
MIB = 1024 * 1024


class RecoveryRequired(RuntimeError):
    pass


def version(value):
    match = VERSION.fullmatch(value or "")
    if not match:
        return None
    return tuple(map(int, match[1].split(".")))


def comparable(value):
    parts = version(value)
    return parts + (0,) * (3 - len(parts))


def http(url, accept="application/json", timeout=25):
    request = Request(url, headers={"User-Agent": "Blog-Studio-Dependencies", "Accept": accept})
    return urlopen(request, timeout=timeout)


def get_json(url, accept="application/json"):
    with http(url, accept, timeout=15) as response:
        return json.load(response)


def download(url, destination, limit, digest=None):
    print(f"下载 {url}", file=sys.stderr, flush=True)
    with http(url, "*/*") as response, destination.open("wb") as target:
        total = 0
        checksum = hashlib.sha256()
        next_report = time.monotonic() + 5
        while chunk := response.read(MIB):
            total += len(chunk)
            if total > limit:
                raise ValueError(f"下载超过大小上限：{url}")
            checksum.update(chunk)
            target.write(chunk)
            if time.monotonic() >= next_report:
                print(f"已下载 {total / MIB:.1f} MiB", file=sys.stderr, flush=True)
                next_report = time.monotonic() + 5
    if not total or (digest and "sha256:" + checksum.hexdigest() != digest):
        raise ValueError(f"下载文件为空或 SHA-256 校验失败：{url}")
    return checksum.digest()


def command(root, *args, timeout=240):
    completed = subprocess.run(args, cwd=root, capture_output=True, encoding="utf-8", errors="replace",
                               timeout=timeout, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if completed.returncode:
        raise RuntimeError((completed.stderr or completed.stdout).strip() or f"{args[0]} 运行失败。")
    return completed.stdout.strip()


def run_hugo(root, destination):
    print("运行 Hugo 构建验证…", file=sys.stderr, flush=True)
    return command(root, "hugo", "--destination", str(destination), "--noBuildLock", timeout=300)


def current_version(root, dependency):
    if dependency.strategy == "theme":
        theme = root / "themes/PaperMod"
        if not (theme / ".git").exists():
            raise ValueError("PaperMod 子模块尚未初始化。")
        describe = command(theme, "git", "describe", "--tags", "--always")
        base = re.search(r"(?:^v?)(\d+(?:\.\d+){1,2})", describe)
        return describe, base[1] if base else None
    source = (root / dependency.file).read_text(encoding="utf-8")
    versions = set(re.findall(dependency.pattern, source))
    if len(versions) != 1:
        raise ValueError("无法识别当前版本，或文件中的版本引用不一致。")
    current = versions.pop()
    if not version(current):
        raise ValueError(f"无法识别当前版本 {current}。")
    return current, current


def github_fallback(package, include_tags):
    if not include_tags:
        try:
            with http(f"{GITHUB}{package}/releases.atom", "application/atom+xml", timeout=12) as response:
                feed = ElementTree.fromstring(response.read(3 * MIB))
            tags = [item.text.rsplit("/", 1)[-1] for item in feed.findall("{*}entry/{*}id") if item.text]
            if tags:
                return {tag.lstrip("v"): {"tag_name": tag, "fallback": package}
                        for tag in tags if version(tag)}
        except (OSError, ElementTree.ParseError):
            pass
    result = subprocess.run(
        ["git", "ls-remote", "--tags", "--refs", f"{GITHUB}{package}.git"],
        capture_output=True, encoding="utf-8", errors="replace", timeout=25,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if result.returncode:
        raise ValueError("GitHub API 暂不可用，且无法从发布订阅或 Git 标签读取版本。") from None
    tags = [line.rsplit("/tags/", 1)[-1] for line in result.stdout.splitlines()]
    return {tag.lstrip("v"): {"tag_name": tag, "fallback": package}
            for tag in tags if version(tag)}


def releases(dependency):
    package = dependency.package
    if dependency.registry == "source-han":
        entry = get_json(f"https://api.github.com/repos/{package}/releases/latest")
        tag = entry["tag_name"].removesuffix("R").lstrip("v")
        if not version(tag):
            raise ValueError("无法识别思源黑体的上游版本。")
        return {tag: entry}
    if dependency.registry == "npm":
        metadata = get_json("https://registry.npmjs.org/" + quote(package, safe="@"), "application/vnd.npm.install-v1+json")
        return {value: entry for value, entry in metadata["versions"].items() if version(value)}
    if dependency.registry == "go":
        with http(f"https://proxy.golang.org/{package}/@v/list", "text/plain") as response:
            return {tag[1:]: {} for tag in response.read().decode().splitlines() if version(tag)}
    if dependency.registry == "go-toolchain":
        return {item["version"][2:]: item for item in get_json("https://go.dev/dl/?mode=json&include=all")
                if item["stable"] and version(item["version"][2:])}
    if dependency.registry == "node-toolchain":
        return {item["version"][1:]: item for item in get_json("https://nodejs.org/dist/index.json")
                if version(item["version"])}
    endpoint = "tags" if dependency.registry == "tags" else "releases"
    count = 100 if endpoint == "tags" else 30
    try:
        url = f"https://api.github.com/repos/{package}/{endpoint}"
        results = ([get_json(url + "/latest")] if endpoint == "releases" and dependency.major is None
                   else get_json(f"{url}?per_page={count}"))
    except (URLError, TimeoutError) as error:
        if isinstance(error, HTTPError) and error.code not in (403, 404, 429):
            raise
        candidates = github_fallback(package, endpoint == "tags")
        if dependency.major is not None and not any(version(item)[0] == dependency.major for item in candidates):
            return github_fallback(package, True)
        return candidates
    return {tag.lstrip("v"): entry for entry in results
            if not entry.get("draft") and not entry.get("prerelease")
            and version(tag := entry.get("tag_name", entry.get("name")))}


def available(dependency, candidates, baseline):
    latest = max(candidates, key=comparable, default=None)
    major = version(baseline)[0] if baseline else dependency.major
    targets = (item for item in candidates if dependency.major is None or version(item)[0] == major)
    target = max(targets, key=comparable, default=None)
    if target and baseline and (comparable(target) > comparable(baseline)
                               or (len(version(baseline)) == 1 and len(version(target)) > 1)):
        return latest, target
    return latest, None


def cross_target(dependency, latest, baseline):
    if not baseline or not latest or version(latest)[0] <= version(baseline)[0]:
        return None
    if dependency.strategy == "go":
        return None
    if dependency.package == "@fancyapps/ui" and version(latest)[0] not in (5, 6):
        return None
    if dependency.package == "mathjax" and version(latest)[0] != 4:
        return None
    return latest


def inspect(root, key, online):
    dependency = CATALOG[key]
    method = {"wenkai": "local", "maple": "local", "pdfjs": "local"}.get(dependency.strategy, dependency.strategy)
    row = {"id": key, "name": dependency.name, "group": dependency.group, "source": dependency.source,
           "path": dependency.file, "method": method, "usage": USAGE[key]}
    try:
        current, baseline = current_version(root, dependency)
        row["current"] = current
    except (FileNotFoundError, PermissionError):
        row.update(status="unavailable", error="无法读取版本来源，请检查文件是否存在且可读。")
        return row
    except Exception as error:
        row.update(status="unavailable", error=str(error))
        return row
    try:
        if method == "bundled":
            row["status"] = "bundled"
            return row
        row["status"] = "unchecked"
        if online:
            latest, target = available(dependency, releases(dependency), baseline)
            row["latest"] = latest
            if not latest:
                row["status"] = "unknown"
                return row
            if method == "manual":
                row["status"] = "manual-update" if target else "current"
                return row
            cross = cross_target(dependency, latest, baseline)
            row.update(target=None if target == cross else target, crossTarget=cross,
                       status="update" if target or cross else "current")
            if latest and baseline and version(latest)[0] > version(baseline)[0] and not cross:
                row["note"] = "跨主版本需要迁移包名或调用接口，请参考上游文档。"
                if not target:
                    row["status"] = "manual-update"
            if method == "theme" and not baseline:
                row["status"] = "unknown"
    except Exception as error:
        row.update(status="check-failed", error=str(error))
    return row


def workflow_dependencies(root):
    uses = {}
    source = (root / WORKFLOW).read_text(encoding="utf-8")
    for package, subpath, ref in ACTION_USE.findall(source):
        paths, refs = uses.setdefault(package, (set(), set()))
        paths.add(subpath.lstrip("/"))
        refs.add(ref)
    return uses


def inspect_action(package, paths, refs, online):
    source = f"{GITHUB}{package}/releases"
    row = {"id": f"action:{package}", "name": package, "group": "GitHub Actions", "source": source,
           "path": WORKFLOW, "method": "workflow", "current": " / ".join(sorted(refs)), "status": "unchecked"}
    row["usage"] = "、".join(sorted(paths - {""}))
    if not online:
        return row
    try:
        dependency = Dependency(package, row["group"], source, WORKFLOW, "", "github", package)
        latest = max(releases(dependency), key=comparable, default=None)
        versions = [version(ref) for ref in refs]
        # A ref such as v5 already follows patches within the v5 line.
        row["latest"] = f"v{latest}" if latest else None
        row["status"] = "unknown"
        if latest and all(versions):
            target = version(latest)
            behind = any(target[:1] > ref if len(ref) == 1 else comparable(latest) > ref + (0,) * (3 - len(ref))
                         for ref in versions)
            row["status"] = "manual-update" if behind else "current"
            if behind:
                row["note"] = "在工作流中修改 uses 引用，并用 GitHub Pages 构建验证。"
    except Exception as error:
        row.update(status="check-failed", error=str(error))
    return row


def list_dependencies(root, online):
    actions = {}
    workflow_error = None
    try:
        actions = workflow_dependencies(root)
    except OSError:
        workflow_error = {"id": "workflow-error", "name": "部署工作流", "group": "GitHub Actions", "source": "",
                          "path": WORKFLOW, "method": "workflow", "status": "unavailable",
                          "error": "无法读取工作流，请检查文件是否存在且可读。"}
    with ThreadPoolExecutor(max_workers=6) as workers:
        entries = [workers.submit(inspect, root, key, online) for key in CATALOG]
        entries.extend(workers.submit(inspect_action, package, paths, refs, online)
                       for package, (paths, refs) in actions.items())
        rows = [entry.result() for entry in entries]
    if workflow_error:
        rows.append(workflow_error)
    rows.extend({"id": key, "name": name, "group": "在线服务", "source": source,
                 "usage": usage, "method": "service", "status": "unversioned"}
                for key, name, source, usage in UNVERSIONED)
    return rows


def single_edit(source, pattern, replacement):
    text, count = re.subn(pattern, replacement, source)
    if count != 1:
        raise ValueError("无法定位需要更新的版本或资源引用。")
    return text


def source_edit(root, stage, relative, content):
    destination = root / relative
    output = stage / ("edit-" + relative.replace("/", "-"))
    output.write_bytes(content.encode("utf-8"))
    return [(destination, output)]


def version_edit(source, pattern, current, target):
    def replace(match):
        offset = match.start(1) - match.start()
        return match[0][:offset] + target + match[0][offset + len(current):]
    matches = list(re.finditer(pattern, source))
    if not matches or any(match[1] != current for match in matches):
        raise ValueError("版本引用已变动，请重新检查。")
    return re.sub(pattern, replace, source)


def prepare_cdn(root, stage, dependency, source, current, target):
    updated = version_edit(source, dependency.pattern, current, target)
    assets = dependency.assets
    if dependency.package == "mathjax" and version(target)[0] == 4:
        updated = updated.replace("/es5/tex-chtml.js", "/tex-mml-chtml.js")
        # Define the configuration before the async bundle can read it.
        script, separator, config = updated.partition("\n")
        if separator and script.startswith('<script id="MathJax-script"'):
            updated = config.rstrip() + "\n" + script + "\n"
        assets = ("https://cdn.jsdelivr.net/npm/mathjax@{version}/tex-mml-chtml.js",)
    if dependency.package == "swiper" and version(target)[0] > 3:
        prefix = "https://cdn.jsdelivr.net/npm/swiper@{version}/swiper-bundle.min."
        assets = (prefix + "css", prefix + "js")
        if version(current)[0] == 3:
            old_urls = tuple(url.format(version=target) for url in dependency.assets)
            for old, new in zip(old_urls, assets):
                updated = single_edit(updated, re.escape(old), new.format(version=target))
            updated = single_edit(updated, 'class="swiper-container"', 'class="swiper swiper-container" id="imgloop-{{ .Ordinal }}"')
            updated = updated.replace('alt=""', 'alt="" loading="lazy"')
            updated = single_edit(updated, r"var swiper = new Swiper\([\s\S]*?\}\);", """new Swiper('#imgloop-{{ .Ordinal }}', {
            pagination: { el: '.swiper-pagination', clickable: true },
            autoHeight: true,
            keyboard: { enabled: true },
            mousewheel: true,
            loop: true
        });""")
    if dependency.package == "@fancyapps/ui" and version(target)[0] >= 5:
        prefix = "https://cdn.jsdelivr.net/npm/@fancyapps/ui@{version}/dist/fancybox/fancybox."
        assets = (prefix + "css", prefix + "umd.js")
        if version(current)[0] == 3:
            for old, new in zip(dependency.assets, assets):
                updated = single_edit(updated, re.escape(old.format(version=target)), new.format(version=target))
            script = assets[1].format(version=target)
            updated = single_edit(updated, re.escape(f'<script src="{script}"></script>'),
                                  f'<script src="{script}"></script>\n<script>Fancybox.bind("[data-fancybox]", {{}});</script>')
    for index, asset in enumerate(assets):
        url = asset.format(version=target)
        checksum = download(url, stage / f"asset-{index}", 32 * MIB)
        if dependency.package == "maplibre-gl":
            integrity = base64.b64encode(checksum).decode("ascii")
            updated = single_edit(updated, rf'({re.escape(url)}" integrity=")sha256-[^"]+', rf'\g<1>sha256-{integrity}')
    return source_edit(root, stage, dependency.file, updated)


def release_asset(entry, filename):
    for asset in entry.get("assets", []):
        if asset["name"] == filename:
            return asset["browser_download_url"], asset.get("digest")
    if entry.get("fallback"):
        return f"{GITHUB}{entry['fallback']}/releases/download/{entry['tag_name']}/{filename}", None
    raise ValueError(f"该版本没有发布所需的安装包：{filename}")


def verify_pin_asset(entry, filename):
    url, _ = release_asset(entry, filename)
    if entry.get("fallback"):
        request = Request(url, method="HEAD", headers={"User-Agent": "Blog-Studio-Dependencies"})
        with urlopen(request, timeout=25):
            pass


def extract_member(archive, filename, destination):
    matches = [member for member in archive.infolist() if Path(member.filename).name == filename]
    if len(matches) != 1:
        raise ValueError(f"安装包中找不到唯一的 {filename}。")
    with archive.open(matches[0]) as source, destination.open("wb") as target:
        shutil.copyfileobj(source, target)


def prepare_pdf(root, stage, entry, target):
    url, digest = release_asset(entry, f"pdfjs-{target}-dist.zip")
    archive = stage / "pdfjs.zip"
    download(url, archive, 110 * MIB, digest)
    output = stage / "pdfjs"
    output.mkdir()
    with ZipFile(archive) as package:
        total = 0
        for member in package.infolist():
            relative = Path(member.filename)
            if (relative.parts and relative.parts[0] in ("build", "web", "LICENSE")
                    and not relative.is_absolute() and all(part not in ("..", ".") and ":" not in part
                                                           and "\\" not in part for part in relative.parts)):
                total += member.file_size
                if total > 180 * MIB:
                    raise ValueError("PDF.js 安装包解压体积异常。")
                if not member.is_dir():
                    destination = output / relative
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    with package.open(member) as source, destination.open("wb") as file:
                        shutil.copyfileobj(source, file)
    for file in ("web/viewer.html", "web/viewer.mjs", "build/pdf.mjs", "build/pdf.worker.mjs", "LICENSE"):
        if not (output / file).is_file():
            raise ValueError(f"PDF.js 安装包缺少 {file}。")
    if f"pdfjsVersion = {target}" not in (output / "build/pdf.mjs").read_text(encoding="utf-8"):
        raise ValueError("PDF.js 文件版本不符。")
    return [(root / "static/js/pdfjs", output)]


def font_tools(cache):
    sys.path.insert(0, str(cache))
    try:
        import fontTools  # noqa: F401
        import brotli  # noqa: F401
    except ImportError:
        print("安装字体子集化工具…", file=sys.stderr, flush=True)
        cache.mkdir(parents=True, exist_ok=True)
        command(cache, sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "--upgrade",
                "--target", str(cache), "fonttools>=4.55,<5", "brotli>=1.1,<2", timeout=240)
        import importlib
        importlib.invalidate_caches()
    from dependency_fonts import prepare_maple, prepare_wenkai
    return prepare_maple, prepare_wenkai


def prepare_fonts(root, stage, cache, dependency, entry, source, current, target):
    maple = dependency.strategy == "maple"
    prepare_maple, prepare_wenkai = font_tools(cache)
    directory = "maple-mono-nf-cn" if maple else "wenkai-screen"
    css_name = "maple-mono" if maple else "wenkai-screen"
    old_directory = root / "static/fonts" / f"{directory}-{current}"
    output = stage / f"{directory}-{target}"
    if not old_directory.is_dir() or (old_directory.parent / output.name).exists():
        raise ValueError("字体目录已经变动，或目标版本目录已存在。")
    pages = stage / "reference"
    run_hugo(root, pages)
    css = stage / f"{css_name}.css"
    license_name = "Maple-Mono-OFL.txt" if maple else "WenKai-Screen-OFL.txt"
    license_output = stage / license_name
    if maple:
        url, digest = release_asset(entry, "MapleMono-NF-CN-unhinted.zip")
        archive = stage / "maple.zip"
        download(url, archive, 220 * MIB, digest)
        font = stage / "MapleMono-NF-CN-Regular.ttf"
        with ZipFile(archive) as package:
            extract_member(package, font.name, font)
        prepare_maple(font, output, css, target, pages)
        license_url = f"https://raw.githubusercontent.com/{dependency.package}/{entry['tag_name']}/OFL.txt"
    else:
        archive = stage / "wenkai.tgz"
        download(entry["dist"]["tarball"], archive, 120 * MIB)
        integrity = entry["dist"].get("integrity", "")
        if integrity.startswith("sha512-"):
            with archive.open("rb") as stream:
                actual = base64.b64encode(hashlib.file_digest(stream, "sha512").digest()).decode("ascii")
            if integrity != "sha512-" + actual:
                raise ValueError("文楷安装包的 SHA-512 校验失败。")
        prepare_wenkai(archive, output, css, target, pages)
        upstream = ".".join(target.split(".")[:2])
        license_url = f"https://raw.githubusercontent.com/lxgw/LxgwWenKai-Screen/v{upstream}/OFL.txt"
    download(license_url, license_output, 128 * 1024)
    if b"SIL OPEN FONT LICENSE" not in license_output.read_bytes():
        raise ValueError("未获取到字体许可文件。")
    return [(root / "static/fonts" / output.name, output),
            (root / "assets/css/extended" / css.name, css),
            (root / "static/fonts" / license_name, license_output),
            *source_edit(root, stage, dependency.file, version_edit(source, dependency.pattern, current, target)),
            (old_directory, None)]


def prepare_go(root, stage, target):
    for name in ("go.mod", "go.sum"):
        shutil.copyfile(root / name, stage / name)
    command(stage, "go", "mod", "edit", f"-require={GALLERY}@v{target}")
    command(stage, "go", "mod", "download", f"{GALLERY}@v{target}")
    return [(root / name, stage / name) for name in ("go.mod", "go.sum")]


def apply_changes(changes, stage, validate):
    applied = []
    recovery = stage / "recovery.json"
    recovery.write_text(json.dumps(
        [{"destination": str(destination), "backup": f"original-{index}", "existed": destination.exists()}
         for index, (destination, _) in enumerate(changes)], ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        for index, (destination, incoming) in enumerate(changes):
            backup = stage / f"original-{index}"
            had_original = destination.exists()
            if had_original:
                destination.replace(backup)
            applied.append((destination, backup, had_original))
            if incoming is not None:
                incoming.replace(destination)
        return validate()
    except BaseException as failure:
        failed = []
        for index, (destination, backup, had_original) in enumerate(reversed(applied)):
            try:
                if destination.exists():
                    destination.replace(stage / f"retired-{index}")
                if had_original:
                    backup.replace(destination)
            except OSError as error:
                failed.append(str(error))
        if failed:
            raise RecoveryRequired(f"部分文件未能恢复，备份和恢复清单保存在 {stage}。\n" + "\n".join(failed)) from failure
        raise


def apply_theme(root, stage, dependency, entry, expected):
    theme = root / "themes/PaperMod"
    if command(theme, "git", "status", "--porcelain", "--untracked-files=all"):
        raise ValueError("PaperMod 子模块中存在未提交的改动。")
    if current_version(root, dependency)[0] != expected:
        raise ValueError("PaperMod 已变动，请重新检查。")
    original = command(theme, "git", "rev-parse", "HEAD")
    branch = command(theme, "git", "rev-parse", "--abbrev-ref", "HEAD")
    command(theme, "git", "fetch", "--no-tags", GITHUB + dependency.package + ".git", f"refs/tags/{entry['tag_name']}")
    commit = command(theme, "git", "rev-parse", "FETCH_HEAD^{commit}")
    probe = subprocess.run(["git", "merge-base", "--is-ancestor", commit, original], cwd=theme,
                           capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if probe.returncode != 1:
        raise ValueError("目标已包含在当前主题中，或无法确认提交关系。")
    command(theme, "git", "checkout", "--detach", commit)
    try:
        return run_hugo(root, stage / "verified")
    except BaseException:
        command(theme, "git", "checkout", original if branch == "HEAD" else branch)
        raise


def sync_hugo(root):
    entries = command(root, "git", "config", "-f", ".gitmodules", "--get-regexp", r"^submodule\..*\.path$")
    submodules = []
    for line in entries.splitlines():
        folder = root / line.split(maxsplit=1)[1]
        if not (folder / ".git").exists():
            raise ValueError(f"请先初始化子模块 {folder.relative_to(root)}。")
        if command(folder, "git", "status", "--porcelain", "--untracked-files=all"):
            raise ValueError(f"子模块 {folder.relative_to(root)} 有未提交改动。")
        submodules.append((folder, command(folder, "git", "rev-parse", "HEAD")))
    stage = Path(tempfile.mkdtemp(prefix="blog-studio-deps-", dir=root / "desktop"))
    preserve_stage = False
    try:
        changes = []
        for name in ("go.mod", "go.sum"):
            original = root / name
            if original.exists():
                copy = stage / name
                shutil.copyfile(original, copy)
                changes.append((original, copy))
            else:
                changes.append((original, None))

        def sync():
            print("更新 Hugo 模块…", file=sys.stderr, flush=True)
            modules = command(root, "hugo", "mod", "get", "-u")
            try:
                print("合并子模块的远程分支…", file=sys.stderr, flush=True)
                theme = command(root, "git", "submodule", "update", "--remote", "--merge")
                return "\n".join(filter(None, (modules, theme, run_hugo(root, stage / "verified"))))
            except BaseException:
                failures = []
                for folder, original in reversed(submodules):
                    try:
                        merge_head = Path(command(folder, "git", "rev-parse", "--git-path", "MERGE_HEAD"))
                        if (folder / merge_head).exists():
                            command(folder, "git", "merge", "--abort")
                        if command(folder, "git", "rev-parse", "HEAD") != original:
                            command(folder, "git", "reset", "--keep", original)
                    except Exception as error:
                        failures.append(f"{folder}: 原提交 {original}，{error}")
                if failures:
                    (stage / "submodule-recovery.txt").write_text("\n".join(failures), encoding="utf-8")
                    raise RecoveryRequired(f"部分子模块未能恢复，原始提交记录在 {stage}。")
                raise

        return {"output": apply_changes(changes, stage, sync)}
    except RecoveryRequired:
        preserve_stage = True
        raise
    finally:
        if not preserve_stage:
            shutil.rmtree(stage, ignore_errors=True)


def update(root, cache, key, expected, target, allow_major=False):
    dependency = CATALOG[key]
    if dependency.strategy in ("manual", "bundled"):
        raise ValueError("此依赖没有独立的自动更新操作。")
    current, baseline = current_version(root, dependency)
    if current != expected:
        raise ValueError("当前版本已变动，请重新检查。")
    candidates = releases(dependency)
    latest, eligible = available(dependency, candidates, baseline)
    cross = cross_target(dependency, latest, baseline)
    if (cross and target == cross and not allow_major
            or target not in candidates or target not in (eligible, cross)):
        raise ValueError("可用版本已变动，请重新检查。")
    relative_files = [dependency.file] if dependency.file else []
    if dependency.strategy == "go":
        relative_files.append("go.sum")
    snapshots = {filename: (root / filename).read_bytes() for filename in relative_files}
    source = snapshots.get(dependency.file, b"").decode("utf-8")
    entry = candidates[target]
    stage = Path(tempfile.mkdtemp(prefix="blog-studio-deps-", dir=root / "desktop"))
    preserve_stage = False
    try:
        if dependency.strategy == "theme":
            output = apply_theme(root, stage, dependency, entry, expected)
        else:
            if dependency.strategy in ("maple", "wenkai"):
                changes = prepare_fonts(root, stage, cache, dependency, entry, source, current, target)
            elif dependency.strategy == "pdfjs":
                if command(root, "git", "status", "--porcelain", "--", "static/js/pdfjs"):
                    raise ValueError("PDF.js 目录有未提交的改动，请先在「Git 与发布」查看差异。")
                changes = prepare_pdf(root, stage, entry, target)
            elif dependency.strategy == "go":
                changes = prepare_go(root, stage, target)
            elif dependency.strategy == "pin":
                if key == "hugo":
                    verify_pin_asset(entry, f"hugo_{target}_linux-amd64.tar.gz")
                elif key == "go" and not any(file["filename"] == f"go{target}.linux-amd64.tar.gz"
                                             for file in entry["files"]):
                    raise ValueError("该 Go 版本没有 Linux amd64 安装包。")
                elif key == "node" and "linux-x64" not in entry["files"]:
                    raise ValueError("该 Node.js 版本没有 Linux x64 安装包。")
                changes = source_edit(root, stage, dependency.file, version_edit(source, dependency.pattern, current, target))
            else:
                changes = prepare_cdn(root, stage, dependency, source, current, target)
            if any((root / name).read_bytes() != data for name, data in snapshots.items()):
                raise ValueError("更新过程中相关文件发生变化，请重新检查。")
            output = apply_changes(changes, stage, lambda: run_hugo(root, stage / "verified"))
    except RecoveryRequired:
        preserve_stage = True
        raise
    finally:
        if not preserve_stage:
            shutil.rmtree(stage, ignore_errors=True)
    return {"version": target, "output": output}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", required=True, type=Path)
    parser.add_argument("--allow-major", action="store_true")
    parser.add_argument("action", choices=["list", "check", "update", "sync"])
    parser.add_argument("id", nargs="?", choices=tuple(CATALOG))
    parser.add_argument("current", nargs="?")
    parser.add_argument("target", nargs="?")
    args = parser.parse_args()
    root = Path.cwd()
    if args.action == "update":
        result = update(root, args.cache, args.id, args.current, args.target, args.allow_major)
    elif args.action == "sync":
        result = sync_hugo(root)
    else:
        result = list_dependencies(root, args.action == "check")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as failure:
        sys.exit(str(failure))
