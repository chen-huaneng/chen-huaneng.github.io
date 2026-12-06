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
| Git 与发布 | 获取远程更新、快进拉取、查看提交历史和文件差异、暂存或取消暂存文件。可以丢弃所选文件的未暂存改动，所选未跟踪文件会移到回收站。可以提交所选文件的当前版本或整个暂存区，然后推送到 `origin/main`。在部署记录中查看 GitHub Pages 工作流结果。 |

游戏页的「下载 Steam 图片」支持按列表或指定 App ID 下载横版和竖版图片，需要 Python 3。

`npm.cmd run build` 用于类型检查和构建，输出位于 `desktop/dist/`。

书架和影视页的「同步豆瓣标记」参考 [douban-backup](https://github.com/zcyoung2000/douban-backup) 的账号标记接口。粘贴本次查询用的豆瓣 Cookie，预览新增和状态变化。当前账号里未找到的条目可逐条勾选后从本地移除。私密标记不参与新增或状态同步。
