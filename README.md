这个仓库用 Hugo 和 PaperMod 构建个人博客，包含文章、书架、影视、游戏和时光胶囊。Windows 上可以用 Blog Studio 管理内容、预览和发布。[在线博客](https://chen-huaneng.github.io/)

## 准备环境

- Git 用于克隆仓库和提交改动。PaperMod 通过 Git 子模块管理。
- Hugo 和 Go 用于构建网站。时光胶囊的图库通过 Hugo Modules 加载。
- Node.js 和 npm 用于运行 Blog Studio。Typora 可选，用来直接打开文章。下载 Steam 图片另需 Python 3。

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
| `hugo.yaml`、`layouts/`、`assets/` | 站点配置、模板和样式。`layouts/shortcodes/` 存放文章用的短代码。 |

创建文章时，可以让 Hugo 使用仓库的 `post` 模板。在下面的示例中，把年份、日期和目录名换成自己的值。打开生成的 `index.md`，在顶部元数据中填写 `title` 并添加 `draft: true`。发布前再将 `draft` 改为 `false`。

```powershell
hugo new content content/posts/2026/2026-12-06-my-post/index.md -k post
```

## 预览与发布

在仓库根目录启动 Hugo，终端会显示本地访问地址。按 `Ctrl+C` 停止预览。

```powershell
hugo server --buildDrafts --disableFastRender
```

发布前将要上线的文章设为可发布，检查页面、图片、链接和 Git 改动。用 Blog Studio 提交并推送，或在终端执行 `git status`、`git add`、`git commit` 和 `git push origin main`。推送到 `main` 后，仓库中的 `Build and deploy` 工作流负责构建网站并部署到 GitHub Pages。`public/` 是 Hugo 生成的目录，提交时选择对应的源文件即可。[查看部署记录](https://github.com/chen-huaneng/chen-huaneng.github.io/actions/workflows/hugo.yaml)
