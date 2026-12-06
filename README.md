这个仓库用 Hugo 和 PaperMod 构建个人博客，包含文章、书架、影视、游戏和时光胶囊。Windows 上可以用 Blog Studio 管理内容、预览和发布。[在线博客](https://chen-huaneng.github.io/)

## 准备环境

- Git 用于克隆仓库和提交改动。PaperMod 通过 Git 子模块管理。
- Hugo 和 Go 用于构建网站。时光胶囊的图库通过 Hugo Modules 加载。
- Node.js 和 npm 用于运行 Blog Studio。Typora 可选，用来直接打开文章。下载 Steam 图片和自动同步城市足迹需要 Python 3.11 或更新版本。

```powershell
git clone --recurse-submodules https://github.com/chen-huaneng/chen-huaneng.github.io.git Blog
cd Blog
```

如果已有本地仓库，可在根目录运行 `git submodule update --init --recursive` 初始化主题。

## 用 Blog Studio 管理博客

在仓库根目录打开 PowerShell。首次运行执行 `npm.cmd ci`，日常启动在 `desktop/` 运行 `npm.cmd start`。

```powershell
cd desktop
npm.cmd ci
npm.cmd start
```

首次启动会下载 Electron 运行时。[桌面端说明](desktop/README.md)

| 页面 | 用法 |
| --- | --- |
| 文章 | 新建草稿，使用 Typora 编辑 Markdown，写完后将状态切换为可发布。 |
| 书架、影视 | 手动新增、编辑或筛选记录。使用「同步豆瓣标记」预览新增和状态变化，核对后应用。豆瓣上未找到的记录需要逐条勾选才会从本地列表移除。 |
| 游戏 | 管理平台、游玩状态、时长和成就。使用「下载 Steam 图片」补齐横版头图和竖版海报。 |
| 时光胶囊 | 批量导入照片，预览、重命名或将照片移到回收站。 |
| 本地预览 | 点击右上角「本地预览」，在浏览器中检查站点和草稿。 |
| Git 与发布 | 查看改动，选择要提交的文件。提交说明留空时使用 `Auto commit at yyyy-MM-dd HH:mm:ss`，也可以自行填写。提交后推送至 `origin/main`，从「部署记录」检查发布结果。 |

## 直接编辑源文件

| 文件或目录 | 管理内容 |
| --- | --- |
| `content/posts/<年份>/<日期>-<文章名>/index.md` | 文章正文及标题、日期、分类、标签等元数据。配图等资源可放在同一文章目录。 |
| `data/books.yaml`、`data/movies.yaml`、`data/games.yaml` | 书籍、影视和游戏记录。新增时可参考各文件开头的字段说明与现有条目。 |
| `content/books/covers/`、`content/movies/posters/`、`content/games/covers/` | 书籍封面、影视海报和游戏图片。资源路径写在对应条目的 `cover` 或 `poster` 字段中。 |
| `content/timecapsule/images/` | 时光胶囊照片。图库会读取该目录，按文件名倒序展示。 |
| `data/timecapsule.json` | 城市足迹。每条记录包含城市名称、城市中心坐标和到访日期。 |
| `hugo.yaml`、`layouts/`、`assets/` | 站点配置、模板和样式。`layouts/shortcodes/` 存放文章用的短代码。 |

创建文章时，可以让 Hugo 使用仓库的 `post` 模板。在下面的示例中，把年份、日期和目录名换成自己的值。打开生成的 `index.md`，在顶部元数据中填写 `title` 并添加 `draft: true`。发布前再将 `draft` 改为 `false`。

```powershell
hugo new content content/posts/2026/2026-12-06-my-post/index.md -k post
```

### 更新城市足迹

通过 Blog Studio 导入照片后，程序会自动读取 JPEG、PNG 和 WebP 的 EXIF GPS 与拍摄日期，将识别出的城市和日期合并到 `data/timecapsule.json`，同一城市同一天只记一次。把照片直接放进目录也可以，GitHub Pages 构建时会调用 Blog Studio 的同一脚本自动扫描。若要在命令行提前更新本地预览，可在仓库根目录运行 `python desktop/scripts/update-timecapsule.py`。

没有 GPS 的照片仍会出现在图库，城市足迹会跳过该照片。缺少 EXIF 日期时，会尝试从文件名读取 `YYYYMMDD` 日期。境外地点、未能匹配城市或日期的照片可以手动补录 `data/timecapsule.json`。自动识别使用 [DataV GeoAtlas](https://datav.aliyun.com/portal/school/atlas/area_selector) 的行政区划，地图标记使用城市中心坐标。脚本在运行环境中读取照片，只向数据源请求行政区划文件。

## 预览与发布

在仓库根目录启动 Hugo，终端会显示本地访问地址。按 `Ctrl+C` 停止预览。

```powershell
hugo server --buildDrafts --disableFastRender
```

发布前将要上线的文章设为可发布，检查页面、图片、链接和 Git 改动。用 Blog Studio 提交并推送，或在终端执行 `git status`、`git add`、`git commit` 和 `git push origin main`。推送到 `main` 后，仓库中的 `Build and deploy` 工作流负责构建网站并部署到 GitHub Pages。`public/` 是 Hugo 生成的目录，提交时选择对应的源文件即可。[查看部署记录](https://github.com/chen-huaneng/chen-huaneng.github.io/actions/workflows/hugo.yaml)
