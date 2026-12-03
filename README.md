# Markdown Academic Studio

在 Obsidian 桌面版（1.15.1 或更新）中创建、编辑和预览 `.mda` 学术笔记。支持公式和定理编号、交叉引用、BibTeX 文献、离线 HTML 和可选的 XeLaTeX PDF 导出。

## 安装

1. 从 GitHub Release 下载 `main.js`、`manifest.json` 和 `styles.css`。本地开发时从 `dist/` 取这三个文件。
2. 把三个文件复制到库的 `.obsidian/plugins/mda-studio/`。不要改文件夹名。
3. 在 Obsidian 的「设置 → 第三方插件」启用 **Markdown Academic Studio**。在「设置 → 文件与链接」打开「检测所有文件扩展名」，让 `.mda` 在文件树中可见。
4. 点击左侧栏的「新建 MDA 笔记」，或在命令面板里执行同名命令。也可右键库内文件夹，在该文件夹中新建。命令使用 Obsidian 的新笔记位置设置，不改变普通新笔记的 `.md` 格式。

可以把 [快速上手样例](examples/Quick%20Start.mda)复制进库，在文件树中打开。创建重名笔记时自动加数字，不覆盖原文件。

## 写作和保存

- 「仅编辑」停止更新重型预览；回到「分栏」或「仅预览」时显示最新内容。
- 默认自动保存，也可用 `Ctrl+S` / `Cmd+S` 保存。若另一窗口或同步工具已写入不同内容，插件不会悄悄覆盖。手动保存时可选择重新载入、确认覆盖或取消。
- 离开笔记时，自动保存开启且未发生冲突会保存。关闭了自动保存，或有冲突、无法写入原文件时，插件会尝试把未保存文字保留为草稿。点击状态栏的恢复入口，或在命令面板执行「恢复 MDA 草稿」，可另存为新笔记，不覆盖原文。
- `.mda` 并非 Obsidian 原生 Markdown 文件，不承诺全局搜索、反向链接或图谱能够索引它。首版没有单栏所见即所得模式。

## 导出和隐私

- 写作、预览和 HTML 导出无需另装 Node.js 或 TeX Live，也不需要账号或网络。插件不收集遥测，不请求远程图片。普通网页链接只有在点击后才会打开。
- HTML 内嵌公式字体及可用的库内 PNG、JPEG、GIF、WebP、AVIF 图片。远程、找不到、指向库外或不支持格式的图片用替代文字显示。「打印」从当前编辑内容生成同样的安全离线文档。
- PDF 和成册是可选功能。需另外安装 XeLaTeX（例如 TeX Live，含 CTeX、中文字体和常用 LaTeX 宏包），然后在插件设置中填可执行文件路径，或让系统从 `PATH` 查找。
- PDF 编译会在**库外的系统临时目录**写下生成的 TeX、所需的库内 PNG/JPEG 插图和编译日志，并运行本机的 XeLaTeX。可将 PDF 复制到库内，或留在临时目录。失败时会保留日志和临时文件。编译关闭 shell escape 并请求 TeX 的文件访问限制，但这不是沙箱。**只用 XeLaTeX 编译可信笔记**。
- 插件设置和未恢复草稿保存在库内插件的 `data.json`；若同步服务同步插件设置，草稿也可能被同步。不要提交个人笔记、设置或草稿到公开仓库。

## 开发与发布

使用 Node.js 22 或更新版本。

```sh
npm ci
npm test
npm run build
```

`dist/` 下的三个文件就是完整安装包。测试使用临时库和合成样例，不使用个人 vault。存在 XeLaTeX 时还会执行真实编译；CI 有独立的 XeLaTeX 检查。

发布时以本目录作为 GitHub 仓库根目录。保持 `package.json` 和 `manifest.json` 的版本一致；推送同名 tag（如 `0.3.0`，不加 `v`）会创建带三个附件的草稿 Release。先用空库安装测试，确认后再发布。要让用户在 Obsidian 内直接搜索安装，还要按[官方流程](https://docs.obsidian.md/plugins/releasing/submit-plugin)提交社区目录。

本项目使用 [MIT 许可](LICENSE)。第三方组件及字体见 [第三方声明](THIRD-PARTY-NOTICES.md)。
