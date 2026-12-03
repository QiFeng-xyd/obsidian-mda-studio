[English](README.md) | 简体中文

# Markdown Academic Studio

[![CI](https://github.com/QiFeng-xyd/obsidian-mda-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/QiFeng-xyd/obsidian-mda-studio/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Obsidian Desktop](https://img.shields.io/badge/Obsidian-Desktop%20%3E%3D1.15.1-7C3AED)

在 Obsidian 桌面版（1.15.1 或更新）中创建、编辑和预览 `.mda` 学术笔记。兼容常用 Markdown 语法，以极少量的扩展语法提供公式和定理自动编号、交叉引用、BibTeX 文献、离线 HTML 导出、中英文界面切换，以及一键转为 LaTeX 文档并编译 PDF / 打印的能力。

## 效果预览

| 分栏工作台（大纲、分组标签与实时预览） | XeLaTeX 成册导出 PDF（内页排版） |
| --- | --- |
| ![分栏工作台与大纲标签预览](./docs/images/split-workspace.png) | ![XeLaTeX 成册 PDF 内页效果](./docs/images/book-pages.png) |

<details>
<summary>更多截图：兼容纯 Markdown、插图与公式编号、BibTeX 文献、成册配置与封面目录</summary>

| 功能演示 | 截图 |
| --- | --- |
| **兼容纯 Markdown**（列表、加粗、公式自动编节） | ![兼容纯 Markdown](./docs/images/markdown-compatible.png) |
| **插图与公式环境**（`::: figure`、`$$...$$ {#eq:...}`、`::: lemma`） | ![插图与公式编号](./docs/images/figures-and-equations.png) |
| **BibTeX 文献引用与自动参考文献表**（`[@key]`） | ![BibTeX 文献引用](./docs/images/bibtex-citations.png) |
| **打印成册弹窗**（自由勾选笔记并调整章序） | ![打印成册弹窗](./docs/images/book-modal.png) |
| **成册 PDF 封面与自动目录** | ![成册 PDF 封面与目录](./docs/images/book-cover-toc.png) |

</details>

## 为什么选择 `.mda`（解决的核心痛点）

- **相比传统 Markdown**：普通 Markdown 缺少定理、引理、定义等学术环境，行间公式没有自动计数器与稳定编号，难以像论文一样按标签交叉引用，也没有原生的 BibTeX 文献引用或直接转为规范 LaTeX 文档的能力。
- **相比直接写 LaTeX**：LaTeX 的文档声明、宏包配置与环境样板较繁琐，日常记笔记、随手推导或整理课堂/论文想法不够轻便。
- **本工作台的定位**：保留 Markdown 的轻量写作体验，**仅在标准 Markdown 之上增加几条直观语法**，即可在 Obsidian 内获得实时编号预览、标签补全与悬停跳转；需要正式排版、打印或合集归档时，可通过内置转换管线直接生成 `.tex` 并调用 XeLaTeX 编译为单篇或成册 PDF，或导出为离线 HTML 通过浏览器打印。

## 快速上手：Markdown 之上的主要扩展语法

完全兼容标准 Markdown（标题、列表、表格、粗斜体、代码块、`$...$` 行内公式、`$$...$$` 行间公式等），主要只增加了以下 6 类轻量语法：

| 扩展点 | 写法示例 | 说明 |
| --- | --- | --- |
| 前置信息与宏/文献 | `+++` 块内的 `title`、`[macros]`、`[bibliography]` | 配置标题、作者、日期、自定义 LaTeX 宏及 `.bib` 文件路径 |
| 章节与公式编号 | `# 引言 {#sec:intro}`、`$$e^{i\pi}+1=0$$ {#eq:euler}` | 为标题或行间公式附加 `{#前缀:标签}`，自动分配并维护计数器（不加标签的 `$$...$$` 不编号） |
| 学术与图表环境 | `::: theorem {#thm:main}` ... `:::` | 支持 `theorem`/`thm`、`lemma`/`lem`、`proposition`/`prop`、`corollary`/`cor`、`definition`/`def`、`example`/`ex`、`algorithm`/`algo`、`figure`/`fig` 等 |
| 文内交叉引用 | `@sec:intro`、`@eq:euler`、`@thm:main` | 按标签自动生成编号链接，编辑时输入 `@` 自动补全，悬停预览、点击跳转；转 LaTeX 时转为 `\cref{...}` |
| BibTeX 文献引用 | `[@knuth1984]` | 在预览、HTML 导出以及 XeLaTeX 单篇/成册 PDF 中自动编号并生成参考文献列表（需在前置信息指定 `.bib` 路径） |
| 脚注、表题与目录 | `^[脚注]`、紧接表格下一行 `Table: 题注 {#tab:t1}`、`[[toc]]` | 支持行内脚注、带编号的表格题注以及自动目录占位 |

> 常用编辑辅助：输入 `:::` 会提示环境代码片段，输入 `{#` 提示标签前缀，按 `Ctrl/Cmd+Shift+L` 可自动为当前标题、环境或公式补全标签。

一段完整的 `.mda` 笔记示例（也可直接复制 [快速上手样例](examples/Quick%20Start.mda)、[英文样例](examples/Academic%20Paper%20(EN).mda) 与 [示例文献库](examples/refs.bib) 进库体验）：

````markdown
+++
title = "快速上手"
authors = ["MDA Studio"]
[macros]
R = "\\mathbb{R}"
[bibliography]
path = "refs.bib"
+++

# 背景与公式 {#sec:intro}

行内公式 $x \in \R$，带编号的行间公式：

$$e^{i\pi} + 1 = 0$$ {#eq:euler}

::: theorem {#thm:example}
由 @eq:euler 可得……详见文献 [@knuth1984]。
:::

回到 @sec:intro，或查看 @thm:example ^[这是一条行内脚注。]。
````

> 语言适配：插件「设置 → 界面语言」支持跟随 Obsidian、简体中文与 English 实时切换；实时预览与 XeLaTeX 导出还会根据正文语种自动适配中文（`ctexart` / `ctexbook`、`定理`、`参考文献`）或英文（`article` / `book`、`Theorem`、`References`）排版模板。

## 快捷键与高效编辑技巧

- **`Ctrl+Shift+L` / `Cmd+Shift+L`（快速补全当前行标签）**：光标停在标题（`# ...`）、环境（`:::thm`）或公式行（`$$` / `$$...$$`）时按下，会自动根据标题文字预填生成 `{#sec:...}` / `{#thm:...}` / `{#eq:...}` 并选中标签名部分，方便直接改成短名；若该行已有标签，则直接选中原有标签正文便于修改。
- **一键给全文缺标签标题补全**：在命令面板执行「**给所有缺标签的标题补上 {#sec:…}**」，可批量为整篇文档补齐章节标签。
- **三类输入触发补全**：
  - 输入 **`@`**：列出当前文档所有标签及实时编号（如 `§ 2.1`、`式 (5)`、`定理 1`），回车直接插入交叉引用。
  - 在环境外行首输入 **`:::`**：弹出 `:::thm`、`:::def`、`:::lem`、`:::cor`、`:::prop`、`:::ex`、`:::algo`、`:::figure` 代码片段，自动生成开闭围栏并把光标停在标签位。
  - 输入 **`{#`**：提示标准标签前缀（`sec:`、`eq:`、`thm:`、`def:`、`cor:`、`prop:`、`lem:`、`ex:`、`fig:`、`tab:`、`algo:`）。
- **左侧大纲与分组标签栏**：点击任意标题或标签直接跳转到对应行；点击标签右侧 **`@`** 按钮把 `@前缀:标签` 插入光标处；点击分组标题可折叠/展开该类别。
- **编辑与布局操作**：`Ctrl+S` / `Cmd+S` 手动保存（遇外部并发修改会弹出冲突选择），`Ctrl+F` / `Cmd+F` 调出查找替换，**双击中间分隔条**可一键复位 50/50 栏宽；预览区悬停 `@引用` 可看浮动卡片、点击平滑跳转。

## 安装

### 方式一：通过 BRAT 安装与自动更新（未上架社区商店前推荐）

1. 在 Obsidian 社区插件市场安装并启用 **BRAT** 插件。
2. 打开「设置 → BRAT → **Add Beta plugin**」，填入 `QiFeng-xyd/obsidian-mda-studio`（或完整仓库链接），版本保持默认的 **Latest** 并添加。
3. 在「设置 → 第三方插件」启用 **Markdown Academic Studio**，并在「设置 → 文件与链接」打开「**检测所有文件扩展名**」，让 `.mda` 文件在文件树中可见。

### 方式二：手动下载安装

1. 从 [GitHub Releases](https://github.com/QiFeng-xyd/obsidian-mda-studio/releases) 下载 `main.js`、`manifest.json` 和 `styles.css`（本地构建则从 `dist/` 取这三个文件）。
2. 把这三个文件复制到库的 `.obsidian/plugins/mda-studio/` 目录（不要改文件夹名）。
3. 在「设置 → 第三方插件」启用 **Markdown Academic Studio**，并在「设置 → 文件与链接」打开「**检测所有文件扩展名**」。

### 开始使用

点击左侧栏的「新建 MDA 笔记」，或在命令面板里执行同名命令，也可右键库内文件夹在该文件夹中新建。命令使用 Obsidian 的新笔记位置设置，不改变普通新笔记的 `.md` 格式。

可以把 [中文样例](examples/Quick%20Start.mda) 或 [英文论文样例](examples/Academic%20Paper%20(EN).mda)复制进库体验。创建重名笔记时自动追加序号，不覆盖原文件。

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

## 致谢

`.mda`（Markdown Academic）语言的设计构想、语法规范与核心渲染引擎参考并基于网络上前人的开源工作 **[markdown-academic](https://quinnjr.github.io/markdown-academic/)**（[GitHub 仓库](https://github.com/quinnjr/markdown-academic)，作者 Joseph R. Quinn）等探索，在此谨致以诚挚感谢。本插件在 `markdown-academic` WASM 渲染器的基础上，面向 Obsidian 桌面环境补充了双栏编辑/预览工作台、智能补全与大纲、中文本地化、安全 HTML 导出及 `.mda` → LaTeX / XeLaTeX PDF 转换脚本。

同时感谢 [KaTeX](https://katex.org/)、[CodeMirror 6](https://codemirror.net/) 及 [Obsidian](https://obsidian.md/) 插件生态提供的底层支持。

本项目使用 [MIT 许可](LICENSE)。第三方组件及字体见 [第三方声明](THIRD-PARTY-NOTICES.md)。
