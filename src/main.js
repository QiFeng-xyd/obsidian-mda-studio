import { Plugin, Notice, Platform, TFolder } from 'obsidian'
import { promptForMdaFile, createMdaFile } from './new-note.js'
import { openDialog } from './dialog.js'
import { MdaView, VIEW_TYPE } from './mda-view.js'
import { BookModal } from './book-modal.js'
import { MdaSettingsTab, DEFAULTS } from './settings.js'
import { ensureWasm, renderToHtml } from './renderer.js'
import { parseBib } from './bib.js'
import { scanDocument } from './scan.js'
import { buildArticleTex, buildBookTex } from './latex.js'

import wasmBase64 from 'mda:wasm'

const SAMPLE = `+++
title = "自检样例"
authors = ["测试"]
date = "2026-11-26"
+++

# 标题 {#sec:a}

行内公式 $x^2+y^2=z^2$，行间公式：

$$e^{i\\pi}+1=0$$ {#eq:e}

::: theorem {#thm:t}
定理陈述。
:::

见 @sec:a 与 @eq:e。
`

export default class MdaStudioPlugin extends Plugin {
  async onload() {
    this.dialogs = new Set()
    const { drafts, ...settings } = (await this.loadData()) || {}
    this.drafts = Array.isArray(drafts) ? drafts : []
    this.settings = Object.assign({}, DEFAULTS, settings)
    this.registerView(VIEW_TYPE, (leaf) => new MdaView(leaf, this))
    this.registerExtensions(['mda'], VIEW_TYPE)
    this.addSettingTab(new MdaSettingsTab(this.app, this))

    this.draftStatus = this.addStatusBarItem()
    this.draftStatus.addClass('mda-draft-status')
    this.draftStatus.createEl('button', { cls: 'mda-draft-status-button' }).onclick = () => this.showDrafts(this.draftStatus.ownerDocument)
    this.refreshDraftStatus()
    const createNote = (event) => {
      const view = this.activeMdaView()
      const file = view?.file || this.app.workspace.getActiveFile()
      const defaults = this.app.fileManager.getNewFileParent(file?.path || '')
      promptForMdaFile(this, event?.currentTarget?.ownerDocument || view?.contentEl.ownerDocument || activeDocument, defaults.path)
    }
    this.addCommand({ id: 'create-note', name: '新建 MDA 笔记', callback: createNote })
    this.addRibbonIcon('file-plus', '新建 MDA 笔记', createNote)
    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      if (!(file instanceof TFolder)) return
      menu.addItem((item) => item.setTitle('新建 MDA 笔记').setIcon('file-plus')
        .onClick((event) => promptForMdaFile(this, event?.target?.ownerDocument || activeDocument, file.path)))
    }))
    this.addCommand({ id: 'recover-draft', name: '恢复 MDA 草稿', callback: () => this.showDrafts() })

    this.addCommand({
      id: 'open-in-mda-view',
      name: '在 mda 视图中打开当前笔记',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile()
        if (!file) return false
        if (!checking) this.openInMdaView(file)
        return true
      }
    })

    this.addCommand({
      id: 'insert-label',
      name: '补全当前行的标签（{#sec:…} / {#thm:…} / {#eq:…}）',
      checkCallback: (checking) => {
        const v = this.activeMdaView()
        if (!v) return false
        if (!checking) v.insertLabel()
        return true
      }
    })

    this.addCommand({
      id: 'labels-all-headings',
      name: '给所有缺标签的标题补上 {#sec:…}',
      checkCallback: (checking) => {
        const v = this.activeMdaView()
        if (!v) return false
        if (!checking) {
          const n = v.addLabelsToAllHeadings()
          if (n) new Notice('已补 ' + n + ' 个标题标签（预填文字已就位，可逐个改成短名）')
        }
        return true
      }
    })

    this.addCommand({
      id: 'rerender',
      name: '重新渲染预览',
      checkCallback: (checking) => {
        const v = this.activeMdaView()
        if (!v) return false
        if (!checking) v.renderNow({ force: true })
        return true
      }
    })

    this.addCommand({
      id: 'export-pdf',
      name: '导出 PDF（xelatex）',
      checkCallback: (checking) => {
        const v = this.activeMdaView()
        if (!v || !Platform.isDesktopApp) return false
        if (!checking) v.exportPdf()
        return true
      }
    })

    this.addCommand({
      id: 'print-book',
      name: '打印成册（多篇合并为一本 PDF）',
      checkCallback: (checking) => {
        const v = this.activeMdaView()
        if (!v || !Platform.isDesktopApp) return false
        if (!checking) this.openBookModal(v)
        return true
      }
    })

    this.addCommand({
      id: 'export-html',
      name: '导出自包含 HTML',
      checkCallback: (checking) => {
        const v = this.activeMdaView()
        if (!v) return false
        if (!checking) v.exportHtml()
        return true
      }
    })

    this.addCommand({
      id: 'print-preview',
      name: '浏览器打印当前预览',
      checkCallback: (checking) => {
        const v = this.activeMdaView()
        if (!v) return false
        if (!checking) v.printPreview()
        return true
      }
    })

    this.addCommand({
      id: 'run-selftest',
      name: '运行自检并写出报告',
      callback: () => this.runSelfTest(true)
    })

  }

  onunload() {
    for (const dialog of this.dialogs || []) dialog.close()
  }

  showDialog(doc, title, onClose) {
    const ui = openDialog(doc, title, () => {
      this.dialogs.delete(ui.dialog)
      onClose?.()
    })
    this.dialogs.add(ui.dialog)
    return ui
  }

  /* ---------------- 设置 ---------------- */

  async saveSettings() {
    const job = (this.dataWrite || Promise.resolve()).then(() => this.saveData({ ...this.settings, drafts: this.drafts }))
    this.dataWrite = job.catch(() => {})
    await job
  }

  async keepDraft(path, text) {
    const draft = { path, text, when: new Date().toISOString() }
    this.drafts.push(draft)
    this.refreshDraftStatus()
    try { await this.saveSettings() }
    catch {
      try {
        await this.recoverDraft(draft)
        this.refreshDraftStatus('MDA 已将草稿另存为恢复笔记')
      } catch {
        this.refreshDraftStatus('MDA 草稿未写入磁盘，请立即恢复')
      }
    }
  }

  async recoverDraft(draft) {
    const parts = draft.path.split('/')
    const name = parts.pop().replace(/\.(?:mda|md)$/i, '') + ' (恢复)'
    const folder = parts.join('/')
    const vault = this.app.vault
    const file = await createMdaFile(vault, vault.getAbstractFileByPath(folder) instanceof TFolder ? folder : '', name, draft.text)
    this.drafts = this.drafts.filter((d) => d !== draft)
    await this.saveSettings().catch(() => {})
    this.refreshDraftStatus()
    return file
  }

  refreshDraftStatus(message) {
    if (!this.draftStatus) return
    this.draftStatus.hidden = !message && !this.drafts.length
    this.draftStatus.firstElementChild.setText(message || ('恢复 MDA 草稿（' + this.drafts.length + '）'))
  }

  showDrafts(doc = this.activeMdaView()?.contentEl.ownerDocument || activeDocument) {
    if (!this.drafts.length) {
      this.refreshDraftStatus()
      new Notice('没有待恢复的 MDA 草稿')
      return
    }
    const { content, close } = this.showDialog(doc, '恢复 MDA 草稿')
    content.createEl('p', { text: '草稿会另存为新笔记，不覆盖原文件。' })
    for (const draft of this.drafts) {
      const button = content.createEl('button', { text: draft.path + ' · ' + new Date(draft.when).toLocaleString() })
      button.onclick = async () => {
        button.disabled = true
        try {
          const file = await this.recoverDraft(draft)
          close()
          await this.openInMdaView(file, { focus: true })
        } catch (err) {
          new Notice('恢复失败：' + err.message)
          button.disabled = false
        }
      }
    }
  }

  /* ---------------- 视图入口 ---------------- */

  activeMdaView() {
    const view = this.app.workspace.getActiveViewOfType(MdaView)
    return view || null
  }

  async openInMdaView(file, opts = {}) {
    const leaf = this.app.workspace.getLeaf('tab')
    await leaf.setViewState({
      type: VIEW_TYPE,
      state: { file: file.path },
      active: true
    })
    await this.app.workspace.revealLeaf(leaf)
    if (opts.focus) leaf.view?.editor?.focus()
  }

  openBookModal(view) {
    new BookModal(view, this).open()
  }

  confirmLatex(doc) {
    return new Promise((resolve) => {
      const { content, close } = this.showDialog(doc, '使用 XeLaTeX 生成 PDF', () => resolve(false))
      content.createEl('p', { text: '这会运行本机的 XeLaTeX 和文档中的 TeX 公式及宏。请只编译来源可信的笔记。' })
      const row = content.createDiv({ cls: 'mda-modal-buttons' })
      const cancel = row.createEl('button', { text: '取消' })
      cancel.onclick = close
      const run = row.createEl('button', { text: '继续编译', cls: 'mod-cta' })
      run.onclick = () => { resolve(true); close() }
      cancel.focus()
    })
  }

  /* ---------------- 平台 / 文件 ---------------- */

  nodeRequire(name) {
    if (typeof require !== 'function') throw new Error('仅桌面端可用')
    return require(name)
  }

  nodeFs() { return this.nodeRequire('fs') }
  nodePath() { return this.nodeRequire('path') }

  vaultBasePath() {
    const adapter = this.app.vault.adapter
    if (!adapter || !adapter.basePath) throw new Error('取不到 vault 路径（仅桌面端可用）')
    return adapter.basePath
  }

  openPath(abs) {
    if (Platform.isDesktopApp) {
      try {
        const { shell } = this.nodeRequire('electron')
        shell.openPath(abs)
        return
      } catch (e) { /* 落到下面的 fallback */ }
      try {
        this.nodeRequire('child_process').spawn('explorer.exe', ['/select,', abs], { detached: true, stdio: 'ignore' }).unref()
        return
      } catch (e) { /* 继续 */ }
    }
    window.open('file:///' + String(abs).replace(/\\/g, '/').replace(/ /g, '%20'))
  }

  ensureWasmLoaded() {
    return ensureWasm({ loadBytes: () => Uint8Array.from(atob(wasmBase64), (c) => c.charCodeAt(0)) })
  }

  /** The same installed CSS supplies the standalone HTML and print styles. */
  async getExportCss() {
    if (this.exportCss !== undefined) return this.exportCss
    const css = await this.app.vault.adapter.read(this.manifest.dir + '/styles.css')
    const extract = (name) => css.split('/* MDA_' + name + '_CSS_BEGIN */')[1]?.split('/* MDA_' + name + '_CSS_END */')[0] || ''
    this.exportCss = extract('DOC') + '\n' + extract('KATEX')
    return this.exportCss
  }

  /* ---------------- 自检 ---------------- */

  async runSelfTest(notify) {
    const report = { when: new Date().toISOString(), platform: Platform.isDesktopApp ? 'desktop' : 'mobile', steps: [], ok: true }
    const step = (name, fn) => {
      try {
        const value = fn()
        report.steps.push({ name, ok: true, value })
      } catch (e) {
        report.ok = false
        report.steps.push({ name, ok: false, error: (e && e.message) || String(e) })
      }
    }

    await this.ensureWasmLoaded().catch((e) => { report.ok = false; report.steps.push({ name: 'wasm-init', ok: false, error: e.message }) })

    step('render', () => {
      const html = renderToHtml(SAMPLE)
      return { length: html.length, hasEnv: html.includes('mdatheorem'), hasEq: html.includes('mdaequation'), hasRef: html.includes('mdaref') }
    })

    step('scan', () => {
      const s = scanDocument(SAMPLE)
      return { headings: s.headings.length, labels: s.labels.length, equations: s.stats.equations }
    })

    step('bib', () => {
      const m = parseBib('@article{a1, author = "Doe, John", title = "T", journal = "J", year = "2020"}')
      return { entries: m.size, first: m.get('a1') ? m.get('a1').title : null }
    })

    if (Platform.isDesktopApp) {
      step('article-tex', () => {
        const r = buildArticleTex(SAMPLE, { fallbackTitle: 'selftest' })
        return { length: r.tex.length, jobname: r.jobname, hasCtex: r.tex.includes('ctexart') }
      })
      step('book-tex', () => {
        const r = buildBookTex({
          title: '自检书',
          files: [{ name: 'a.mda', src: SAMPLE }, { name: 'b.mda', src: SAMPLE }]
        })
        return { length: r.tex.length, chapters: r.chapters }
      })

    }

    const json = JSON.stringify(report, null, 2)
    await this.app.vault.adapter.write(this.manifest.dir + '/selftest.json', json)
    if (notify) new Notice(report.ok ? '自检通过，报告已写入插件目录' : '自检有失败项，见 selftest.json')
    return report
  }
}
