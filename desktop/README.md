# Blog Studio

在当前 Blog 仓库内使用的 Windows 桌面工作台。需要 Node.js、npm、Git 和 Hugo。安装 Typora 后可直接从文章页打开 Markdown 文件。

在仓库根目录运行：

```powershell
cd desktop
npm.cmd ci
npm.cmd start
```

首次启动会下载并校验 Windows Electron 运行时。官方地址连接失败时会自动尝试镜像，已下载的运行时保存在项目缓存中，重新运行 `npm.cmd ci` 后仍可使用。也可以运行 `npm.cmd run setup:electron` 提前安装运行时。

| 页面 | 操作 |
| --- | --- |
| 书架、影视、游戏 | 搜索、按状态筛选以及新建、编辑、移除记录。修改直接写入 `data/*.yaml`。 |
| 时光胶囊 | 批量导入、预览、重命名和移到回收站。安装 Python 3.11 或更新版本后，导入时会自动同步城市足迹。 |
| 文章 | 使用现有 Hugo 模板创建草稿。点击 Typora 编辑，点击状态切换草稿和可发布。 |
| 本地预览 | 启动包含草稿的 Hugo 预览，在浏览器中查看站点和文章。应用关闭时停止预览。 |
| 依赖更新 | 检查字体、页面组件、PaperMod、Hugo 模块和部署工具的版本，逐项更新并运行本地 Hugo 验证。 |
| Git 与发布 | 获取远程更新、快进拉取、查看提交历史和文件差异、暂存或取消暂存文件。可以丢弃所选文件的未暂存改动，所选未跟踪文件会移到回收站。可以提交所选文件的当前版本或整个暂存区，然后推送到 `origin/main`。在部署记录中查看 GitHub Pages 工作流结果。 |

游戏页的「下载 Steam 图片」支持按列表或指定 App ID 下载横版和竖版图片，需要 Python 3。

`npm.cmd run build` 用于类型检查和构建，输出位于 `desktop/dist/`。

在「依赖更新」中点击「检查上游版本」，比较当前版本和上游版本，再选择要更新的项目。思源黑体与 GitHub Actions 显示版本和上游入口，看到新版本后可按界面提示手动更新。Fuse.js 随 PaperMod 更新。首次更新霞鹜文楷或 Maple Mono 时，管理器会用 Python 3.11 或更新版本和 pip 安装子集化工具到应用缓存。Hugo 构建失败时会恢复本次更新替换的文件。部署工具的版本改动用本机 Hugo 验证，实际部署环境的结果可在发布后查看。更新留在 Git 工作区，确认后可在「Git 与发布」提交。

出现「跨版本至」时，确认后即可试用新的主版本。MathJax、Swiper 和 Fancybox 的升级会同步迁移其模板，其他依赖仍需在本地预览验证交互。Go 模块跨主版本可能更换模块路径，请按模块文档迁移。

「同步主题与模块」依次执行 `hugo mod get -u` 和 `git submodule update --remote --merge`，然后运行本地 Hugo 构建。这项操作跟踪子模块的远程分支，单独点击 PaperMod 的版本按钮则跟踪发行标签。子模块存在未提交改动时会停止同步。

书架和影视页的「同步豆瓣标记」参考 [douban-backup](https://github.com/zcyoung2000/douban-backup) 的账号标记接口。粘贴本次查询用的豆瓣 Cookie，预览新增和状态变化。当前账号里未找到的条目可逐条勾选后从本地移除。私密标记不参与新增或状态同步。
