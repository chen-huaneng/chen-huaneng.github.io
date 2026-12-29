# Blog Studio

在当前 Blog 仓库内使用的 Windows 桌面工作台。运行已打包的应用不需要先启动 npm；检查更新和重新打包需要 Node.js、npm。Git 和 Hugo 用于管理与预览博客。安装 Typora 后可直接从文章页打开 Markdown 文件。

在仓库根目录运行：

```powershell
cd desktop
npm.cmd ci
npm.cmd run package
```

打包完成后，直接双击 `desktop/release/Blog Studio/Blog Studio.exe`。这是 Windows 便携应用，请保留完整的应用目录及其在 Blog 仓库中的位置（可以为 EXE 创建桌面快捷方式）。应用无需安装，不要单独移动 EXE。开发调试仍可使用 `npm.cmd start`。

应用图标统一使用 `desktop/public/studio-icon.png`。打包时会自动生成多尺寸 Windows ICO 并写入 EXE 的原生图标资源，不再使用 Electron 默认图标。生成的 ICO 位于应用目录的 `resources/app/dist/studio-icon.ico`，可用于桌面快捷方式。如果 Windows 暂时仍显示旧图标，可重新创建快捷方式或等待系统图标缓存刷新。

首次打包会下载并校验 Windows Electron 运行时。官方地址连接失败时会自动尝试镜像，已下载的运行时保存在项目缓存中，重新运行 `npm.cmd ci` 后仍可使用。也可以运行 `npm.cmd run setup:electron` 提前安装运行时。

### 更新应用

点击顶部「检查更新」。应用对管理器的源码、静态资源、脚本和构建配置计算 SHA-256 指纹；仅在本地源码有变化或尚未打包时才重新构建完整应用。博客文章、图片、Git 记录和 Hugo 产物不参与比较。正常的 Git 拉取或 AI 修改管理器后，再点击此按钮即可更新，不需要修改版本号，也不会自动拉取远程代码。

打包完成后点击「重启并应用」，等待旧进程退出，再替换固定位置的应用并自动打开。打包失败不会覆盖旧应用。如稍后更新，可以重新点击检查更新继续使用已打包的新版。手动重新打包时先关闭运行中的应用，再执行 `npm.cmd run package`。更新日志位于 `desktop/release/update.log`，生成的 release 目录不会提交到 Git。

| 页面 | 操作 |
| --- | --- |
| 时光胶囊 | 批量导入、预览、重命名和移到回收站。安装 Python 3.11 或更新版本后，导入时会自动同步城市足迹。 |
| 文章 | 使用现有 Hugo 模板创建草稿。点击 Typora 编辑，点击状态切换草稿和可发布。 |
| 本地预览 | 启动包含草稿的 Hugo 预览，在浏览器中查看站点和文章。应用关闭时停止预览。 |
| Git 与发布 | 获取远程更新、快进拉取、查看提交历史和文件差异、暂存或取消暂存文件。可以丢弃所选文件的未暂存改动，所选未跟踪文件会移到回收站。可以提交所选文件的当前版本或整个暂存区，然后推送到 `origin/main`。在部署记录中查看 GitHub Pages 工作流结果。 |

`npm.cmd run build` 用于类型检查和构建，输出位于 `desktop/dist/`。

### 清理历史 Hugo 临时构建目录

点击工作台右上角「清理 Hugo 临时构建产物」（垃圾桶图标），扫描系统 TEMP 的实际位置。程序会识别超过 7 天且确认为 Abel 博客生成站点的历史构建副本，显示完整路径、大小和最后改动时间，点击永久清理才执行删除。不会删除仓库 `public/`、源代码、测试源数据、共享 Hugo 缓存、近期构建或不能验证来源的目录。执行前停止其他终端中的 Hugo 与测试进程。

AI 辅助开发时优先使用 `hugo server --renderToMemory`；如需使用 `hugo --destination` 进行静态输出测试，应为该次任务创建独立目录，并在测试结束（包括失败）后清理该目录，不要持续留下完整网站副本。
