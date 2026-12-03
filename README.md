English | [简体中文](README.zh-CN.md)

# Markdown Academic Studio

[![CI](https://github.com/QiFeng-xyd/obsidian-mda-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/QiFeng-xyd/obsidian-mda-studio/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Obsidian Desktop](https://img.shields.io/badge/Obsidian-Desktop%20%3E%3D1.15.1-7C3AED)

Create, edit, and preview `.mda` (Markdown Academic) notes in Obsidian desktop (`1.15.1` or newer). Built on standard Markdown with only a handful of lightweight extensions, it brings automatic equation and theorem numbering, cross-references, BibTeX citations, self-contained HTML export, bilingual UI (English / 简体中文), and built-in conversion to LaTeX for XeLaTeX PDF compilation and printing.

## Screenshots

| Split Workspace (Outline, Labels & Live Preview) | Compiled XeLaTeX Book PDF (Inner Pages) |
| --- | --- |
| ![Split workspace with outline, grouped labels, and live preview](./docs/images/split-workspace.png) | ![Compiled PDF book pages with numbered equations, figures, and theorem boxes](./docs/images/book-pages.png) |

<details>
<summary>More screenshots: pure Markdown compatibility, figures, BibTeX references, book builder & cover/TOC</summary>

| Feature | Preview |
| --- | --- |
| **Pure Markdown compatible** (lists, bold, math, auto-numbered sections) | ![Pure Markdown compatibility](./docs/images/markdown-compatible.png) |
| **Figures & numbered equations** (`::: figure`, `$$...$$ {#eq:...}`, `::: lemma`) | ![Figures and numbered equations](./docs/images/figures-and-equations.png) |
| **BibTeX citations & auto bibliography** (`[@key]`) | ![BibTeX citations and references](./docs/images/bibtex-citations.png) |
| **Compile book modal** (select notes & reorder chapters) | ![Compile book modal](./docs/images/book-modal.png) |
| **Compiled PDF book cover & table of contents** | ![Compiled book cover and TOC](./docs/images/book-cover-toc.png) |

</details>

## Why `.mda`?

- **Compared to standard Markdown**: Plain Markdown lacks native theorem/lemma/definition environments, automatic counters for display equations, label-based cross-references, native BibTeX citations, and a clean path to structured LaTeX documents.
- **Compared to writing raw LaTeX**: Full LaTeX preambles, packages, and verbose environment boilerplate slow down everyday note-taking, derivations, and quick idea capture.
- **What this studio does**: It stays compatible with standard Markdown while adding **just a few intuitive rules**, giving you live numbered previews, smart autocomplete, and hover reference cards inside Obsidian. When you are ready for formal typesetting or printing, built-in converters turn your notes into `.tex` and compile single articles or multi-chapter PDF books via XeLaTeX, or export offline HTML for browser printing.

## Quick Start: Syntax Added on Top of Markdown

Standard Markdown (headings, lists, tables, emphasis, code fences, inline `$...$`, and display `$$...$$` math) works as usual, extended by six compact constructs:

| Extension | Example | Behavior |
| --- | --- | --- |
| Frontmatter, macros & bib | `title`, `[macros]`, `[bibliography]` inside `+++` | Sets document metadata, custom LaTeX macros, and `.bib` file path |
| Numbered headings & equations | `# Intro {#sec:intro}`, `$$e^{i\pi}+1=0$$ {#eq:euler}` | Attaches `{#prefix:label}` for automatic numbering (`$$...$$` without a label stays unnumbered) |
| Theorem & figure environments | `::: theorem {#thm:main}` ... `:::` | Supports `theorem`/`thm`, `lemma`/`lem`, `proposition`/`prop`, `corollary`/`cor`, `definition`/`def`, `example`/`ex`, `algorithm`/`algo`, and `figure`/`fig` |
| Cross-references | `@sec:intro`, `@eq:euler`, `@thm:main` | Renders numbered links with `@` autocomplete, hover preview, and click-to-jump; exports as `\cref{...}` in LaTeX |
| BibTeX citations | `[@knuth1984]` | Auto-numbers citations and generates a bibliography in preview, HTML export, and XeLaTeX PDF/book export (using the configured `.bib` file) |
| Footnotes, table captions & TOC | `^[footnote]`, `Table: Caption {#tab:t1}` on the line right after a table, `[[toc]]` | Inline footnotes, numbered table captions, and table of contents placeholder |

> Editing helpers: type `:::` for environment snippets, `{#` for label prefixes, or press `Ctrl/Cmd+Shift+L` to insert a label on the current heading, environment, or equation.

Minimal complete `.mda` example (or copy [examples/Quick Start.mda](examples/Quick%20Start.mda), [examples/Academic Paper (EN).mda](examples/Academic%20Paper%20(EN).mda), and [examples/refs.bib](examples/refs.bib) into your vault):

````markdown
+++
title = "Quick Start"
authors = ["MDA Studio"]
[macros]
R = "\\mathbb{R}"
[bibliography]
path = "refs.bib"
+++

# Background & Equations {#sec:intro}

Inline math $x \in \R$, and a numbered display equation:

$$e^{i\pi} + 1 = 0$$ {#eq:euler}

::: theorem {#thm:example}
By @eq:euler, the result follows; see [@knuth1984].
:::

Back to @sec:intro, or check @thm:example ^[An inline footnote.].
````

> Language support: **Settings -> Interface language** supports `Auto (follow Obsidian)`, `简体中文`, and `English`. Preview localization and XeLaTeX export automatically adapt between English (`article` / `book`, `Theorem`, `References`) and Chinese (`ctexart` / `ctexbook`, `定理`, `参考文献`) based on note content.

## Shortcuts & Editing Tips

- **`Ctrl+Shift+L` / `Cmd+Shift+L` (Quick label)**: On a heading (`# ...`), environment (`:::thm`), or equation (`$$` / `$$...$$`) line, automatically inserts `{#sec:...}`, `{#thm:...}`, or `{#eq:...}` prefilled from the heading text and selects the name so you can type a shorter alias right away. If the line already has a label, it selects the existing label body for quick editing.
- **Batch-label all headings**: Run **Add `{#sec:…}` labels to all unlabeled headings** from the command palette to label every unannotated section in one go.
- **Trigger-based autocomplete**:
  - Type `@` to list all labels in the current document along with their live rendered numbers (`§ 2.1`, `Eq (5)`, `Theorem 1`).
  - Type `:::` at the start of a line (outside an environment) to insert `:::type {#prefix:} ... :::` snippets.
  - Type `{#` to pick from standard label prefixes (`sec:`, `eq:`, `thm:`, `def:`, `cor:`, `prop:`, `lem:`, `ex:`, `fig:`, `tab:`, `algo:`).
- **Outline & label sidebar**: Click any heading or label to jump to its line; click **`@`** next to a label to insert `@prefix:label` at the cursor; click a group header to collapse or expand that category.
- **Editor & layout**: `Ctrl+S` / `Cmd+S` saves manually (with conflict prompt if changed externally), `Ctrl+F` / `Cmd+F` opens in-editor find & replace, **double-click the center splitter** to reset the 50/50 split ratio, and hover or click `@ref` links in the preview for popup cards and jump-to-target.

## Installation

### Option 1: Install via BRAT (Recommended before Community Directory approval)

1. Install and enable the **BRAT** plugin from Obsidian Community Plugins.
2. Open **Settings -> BRAT -> Add Beta plugin** and enter `QiFeng-xyd/obsidian-mda-studio` (or the full GitHub URL), keeping the default **Latest** version.
3. Enable **Markdown Academic Studio** under **Settings -> Community plugins**, and turn on **Detect all file extensions** under **Settings -> Files & links** so `.mda` files appear in the file explorer.

### Option 2: Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from a [GitHub Release](https://github.com/QiFeng-xyd/obsidian-mda-studio/releases) (or take them from `dist/` after building locally).
2. Copy those three files into `<your-vault>/.obsidian/plugins/mda-studio/`. Keep the folder name `mda-studio`.
3. Enable **Markdown Academic Studio** under **Settings -> Community plugins**, and turn on **Detect all file extensions** under **Settings -> Files & links**.

### Getting started

Click **Create MDA note** in the left ribbon, run the command from the command palette, or right-click a folder in the file explorer. This respects Obsidian's default new-note location setting without changing `.md` for regular notes.

Copy [examples/Quick Start.mda](examples/Quick%20Start.mda) or [examples/Academic Paper (EN).mda](examples/Academic%20Paper%20(EN).mda) into your vault to try it immediately. Creating a note with an existing name appends a number instead of overwriting.

## Writing & Saving

- **Editor-only mode** pauses heavy WASM/KaTeX preview updates; switching back to **Split** or **Preview** catches up with the latest content.
- Auto-save is enabled by default, and `Ctrl+S` / `Cmd+S` saves manually. If another window or sync tool changed the file on disk, the plugin will not silently overwrite it; manual saves prompt you to reload, overwrite, or cancel.
- Leaving a note saves automatically when auto-save is on and there is no conflict. When auto-save is off, or a conflict/write error occurs, unsaved text is preserved as a draft. Use the status bar recovery button or the **Recover MDA draft** command to save it as a new note without overwriting the original.
- `.mda` files are not native Obsidian Markdown files; global search, backlinks, and graph indexing are not guaranteed, and there is no single-pane Live Preview mode in v0.3.

## Export & Privacy

- Writing, live preview, and HTML export work completely offline without Node.js, TeX Live, accounts, or network requests. The plugin collects no telemetry and never fetches remote images; external links only open when clicked.
- Exported HTML embeds KaTeX fonts and resolved in-vault PNG, JPEG, GIF, WebP, or AVIF images. Remote, missing, out-of-vault, or unsupported images fall back to alt text. **Print** generates the same self-contained offline document.
- PDF and multi-chapter book compilation are optional and require a local XeLaTeX installation (such as TeX Live with CTeX and common LaTeX packages). Configure the executable path in plugin settings or make `xelatex` available on `PATH`.
- PDF compilation writes the generated `.tex`, required in-vault PNG/JPEG images, and logs to a **system temporary directory outside your vault** and runs local `xelatex`. You can keep the PDF in temp or copy it into the vault; on failure, logs and temp files are preserved for inspection. Compilation passes `-no-shell-escape` and restricted TeX I/O (`openin_any=p`, `openout_any=p`), though this is not a sandbox. **Only compile trusted notes with XeLaTeX.**
- Plugin settings and unrecovered drafts are stored in the plugin's `data.json` inside your vault. If your sync service syncs plugin data, drafts may sync as well; do not commit personal notes, settings, or drafts to public repositories.

## Development & Release

Requires Node.js 22 or newer.

```sh
npm ci
npm test
npm run build
```

The three files under `dist/` form the complete plugin bundle. Tests run against temporary vaults and synthetic fixtures (never personal vaults) and include real `xelatex` compilation when available; CI runs an independent XeLaTeX check.

Use this directory as the GitHub repository root. Keep `package.json` and `manifest.json` versions identical; pushing a matching tag (such as `0.3.0`, without `v`) creates a draft GitHub Release with the three plugin assets attached. Test in a clean vault before publishing, and follow the [official submission guide](https://docs.obsidian.md/plugins/releasing/submit-plugin) to list the plugin in the Obsidian Community directory.

## Acknowledgments

The `.mda` (Markdown Academic) language design, syntax conventions, and core rendering engine are inspired by and built upon prior open-source work from **[markdown-academic](https://quinnjr.github.io/markdown-academic/)** ([GitHub repository](https://github.com/quinnjr/markdown-academic) by Joseph R. Quinn) and related academic Markdown efforts. Building on top of the `markdown-academic` WASM renderer, this studio adds an Obsidian desktop workspace, autocomplete and outline navigation, Chinese localization, safe offline HTML export, and an `.mda` to LaTeX / XeLaTeX PDF pipeline.

Thanks also to [KaTeX](https://katex.org/), [CodeMirror 6](https://codemirror.net/), and the [Obsidian](https://obsidian.md/) plugin ecosystem.

Licensed under the [MIT License](LICENSE). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for third-party licenses and font notices.
