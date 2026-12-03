import { ItemView, Notice, TFile } from 'obsidian'
import katex from 'katex'
import { createEditor } from './editor.js'
import { SaveSession } from './save-session.js'
import { renderTemplate, fitRenderedMath } from './renderer.js'
import { standaloneHtml } from './document-html.js'
import { assertLocalOutput, resolveLocalImage, resolveVaultFile } from './local-assets.js'
import { parseBib } from './bib.js'
import { scanDocument, countWords, parseFrontMatter } from './scan.js'
import { buildArticleTex, referencedImages, compileTex, collectPdf, LatexError } from './latex.js'
import { mdaCompletions, refItemsFromScan } from './completion.js'
import { detectBlock, findEquationCloseLine, planLabelInsertion, selectionFor, PREFIX_ORDER } from './label-actions.js'
import { parseAnchorHref, resolveRefTarget, tipPosition, scrollTopFor, normalizeLabelId, buildIdIndex } from './preview-ux.js'
import { messages } from './i18n.js'

export const VIEW_TYPE = 'mda-academic-view'

export class MdaView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf)
    this.plugin = plugin
    this.file = null
    this.editor = null
    this.session = null
    this.loadToken = 0
    this.renderToken = 0
    this.mode = plugin.settings.defaultMode || 'split'
    this.scan = null
    this.syncAnchors = []

    this.busyPdf = false
    this.ready = false
    this.pendingFile = null
    this.collapsedGroups = new Set()
  }

  getViewType() { return VIEW_TYPE }
  getIcon() { return 'file-text' }
  getDisplayText() { return this.file ? this.file.basename : 'mda' }
  getState() { return this.file ? { file: this.file.path } : {} }
  t() { return this.plugin.t ? this.plugin.t() : messages('en') }

  async setState(state, result) {
    await super.setState(state, result)
    if (state && state.file) {
      const f = this.app.vault.getAbstractFileByPath(state.file)
      if (f instanceof TFile) await this.loadFile(f)
    }
  }

  async onLoadFile(file) { await this.loadFile(file) }
  async onUnloadFile() { ++this.loadToken; this.pendingFile = null; await this.leaveFile() }

  /* ---------------- 生命周期 ---------------- */

  async onOpen() {
    const t = this.t()
    const root = this.contentEl
    root.empty()
    root.addClass('mda-root')
    // 工具条
    const bar = root.createDiv({ cls: 'mda-toolbar' })
    this.modeButtons = {}
    for (const [mode, label] of [['split', t.modeSplit], ['editor', t.modeEditor], ['preview', t.modePreview]]) {
      const b = bar.createEl('button', { cls: 'mda-btn', text: label })
      b.onclick = () => this.setMode(mode)
      this.modeButtons[mode] = b
    }
    bar.createDiv({ cls: 'mda-spacer' })
    const mk = (label, title, fn) => {
      const b = bar.createEl('button', { cls: 'mda-btn', text: label })
      b.title = title
      b.onclick = fn
      return b
    }
    this.btnPdf = mk(t.btnPdf, t.btnPdfTitle, () => this.exportPdf())
    this.btnBook = mk(t.btnBook, t.btnBookTitle, () => this.plugin.openBookModal(this))
    this.btnHtml = mk(t.btnHtml, t.btnHtmlTitle, () => this.exportHtml())
    this.btnPrint = mk(t.btnPrint, t.btnPrintTitle, () => this.printPreview())
    this.btnReload = mk('↻', t.btnReloadTitle, () => this.renderNow({ force: true }))
    this.btnOutline = mk('◧', t.btnOutlineTitle, () => this.toggleOutline())
    this.conflictEl = root.createDiv({ cls: 'mda-conflict' })
    this.conflictEl.hidden = true

    // 主体：大纲 + 编辑 + 可拖动分隔条 + 预览
    const body = root.createDiv({ cls: 'mda-body' })
    this.outlineEl = body.createDiv({ cls: 'mda-outline' })
    this.workspaceEl = body.createDiv({ cls: 'mda-workspace' })
    this.editorPane = this.workspaceEl.createDiv({ cls: 'mda-pane mda-editor-pane' })
    this.editorHost = this.editorPane.createDiv({ cls: 'mda-editor-host' })
    this.splitterEl = this.workspaceEl.createDiv({ cls: 'mda-splitter', attr: { title: t.splitterTitle } })
    this.previewScroll = this.workspaceEl.createDiv({ cls: 'mda-pane mda-preview-pane' })
    this.previewEl = this.previewScroll.createEl('article', { cls: 'mdadocument' })
    this.setupPreviewInteractions()

    // 状态栏
    const status = root.createDiv({ cls: 'mda-statusbar' })
    this.statusFile = status.createSpan({ cls: 'mda-status-item', text: t.statusReady })
    status.createDiv({ cls: 'mda-spacer' })
    this.statusCursor = status.createSpan({ cls: 'mda-status-item', text: t.statusCursor(1, 1) })
    this.statusWords = status.createSpan({ cls: 'mda-status-item', text: t.statusWords(0) })
    this.statusStats = status.createSpan({ cls: 'mda-status-item', text: '' })
    this.statusSave = status.createSpan({ cls: 'mda-status-item', text: '—' })

    this.applyMode()
    this.applyOutlineVisibility()
    this.applySplitRatio(this.plugin.settings.splitRatio, { save: false })
    this.setupSplitter()
    this.bindWindow()
    this.register(root.onWindowMigrated(() => {
      ++this.renderToken
      this.editor?.view.setRoot(root.getRootNode())
      this.bindWindow()
      this.scheduleRender()
    }))

    // 快捷键：Ctrl/Cmd+S 保存，Ctrl/Cmd+Shift+L 补标签
    this.registerDomEvent(root, 'keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      if (e.key.toLowerCase() === 'l' && e.shiftKey) {
        e.preventDefault()
        this.insertLabel()
        return
      }
      if (e.key.toLowerCase() === 's') {
        e.preventDefault()
        this.save({ manual: true })
      }
    })

    this.registerEvent(this.app.vault.on('modify', (file) => {
      const session = this.session
      if (!session || file !== session.file) return
      void session.enqueue(async () => {
        if (this.session !== session || session.dirty) return
        const disk = await this.app.vault.read(file)
        if (this.session === session && !session.dirty && disk !== session.baseline) this.replaceFromDisk(session, disk)
      }).catch(() => {})
    }))
    this.registerEvent(this.app.vault.on('rename', (file) => {
      if (this.file === file) this.setStatus(file.path)
    }))
    this.registerEvent(this.app.vault.on('delete', (file) => {
      if (this.file === file) this.setStatus(this.t().fileDeletedStatus, true)
    }))

    this.ready = true
    if (this.pendingFile) {
      const file = this.pendingFile
      this.pendingFile = null
      await this.loadFile(file)
    }
  }

  async onClose() {
    ++this.loadToken
    this.ready = false
    this.pendingFile = null
    this.releaseWindow?.()
    this.releaseWindow = null
    clearTimeout(this.flashTimer)
    this.flashTarget = null
    await this.leaveFile()
  }

  async leaveFile() {
    const session = this.session
    this.session = null
    this.file = null
    this.cancelConflict?.()
    clearTimeout(this.autosaveTimer)
    clearTimeout(this.renderTimer)
    ++this.renderToken
    this.removeEditorScroll?.()
    clearTimeout(this.layoutTimer)
    clearTimeout(this.scrollTimer)
    this.syncing = false
    this.syncAnchors = []
    this.previewSource = undefined
    this.sidebarSource = undefined
    this.hideRefTip()
    this.editor?.destroy()
    this.editor = null
    if (!session) return
    await session.enqueue(async () => {
      if (!session.dirty) return
      if (this.plugin.settings.autoSave) {
        try { if ((await session.commit()).saved) return } catch { /* keep a recovery copy */ }
      }
      await this.plugin.keepDraft(session.file.path, session.text)
    })
  }

  /* ---------------- 载入 / 保存 ---------------- */

  async loadFile(file) {
    if (!file) return
    if (!this.ready) { this.pendingFile = file; return }
    const token = ++this.loadToken
    if (this.file === file && this.editor) return
    await this.leaveFile()
    if (!this.ready || token !== this.loadToken) return
    try {
      const content = await this.app.vault.read(file)
      if (!this.ready || token !== this.loadToken) return
      this.file = file
      this.session = new SaveSession(this.app.vault, file, content)
      this.previewEl.empty()
      this.previewIdMap = null
      this.scan = null
      const t = this.t()
      this.editor = createEditor(this.editorHost, {
        doc: content,
        placeholder: t.editorPlaceholder,
        onChange: (text) => this.onDocChanged(text),
        onCursor: (line, col) => { this.statusCursor.setText(this.t().statusCursor(line, col)) },
        extraExtensions: [mdaCompletions({ getRefItems: () => this.buildRefItems(), getLocale: () => this.plugin.locale() })]
      })
      this.setupScrollSync()
      this.setStatus(file.path)
      this.setSaveState(t.saveSaved)
      await this.renderNow()
    } catch (err) {
      if (token === this.loadToken && this.ready) this.setStatus(this.t().openFailed(err.message), true)
    }
  }

  replaceFromDisk(session, disk) {
    if (session !== this.session) return
    this.suppress = true
    try { this.editor.setValue(disk) } finally { this.suppress = false }
    session.baseline = disk
    session.text = this.editor.getValue()
    this.setSaveState(this.t().saveReloaded)
    this.setStatus(session.file.path)
    this.scheduleRender()
  }

  onDocChanged(text) {
    if (this.suppress || !this.session) return
    this.session.text = text
    ++this.renderToken
    const t = this.t()
    this.setSaveState(this.session.dirty ? t.saveUnsaved : t.saveSaved)
    this.scheduleRender()
    this.scheduleAutosave()
  }

  scheduleRender() {
    clearTimeout(this.renderTimer)
    if (this.ready) this.renderTimer = setTimeout(() => { void this.renderNow() }, this.plugin.settings.renderDelay)
  }

  scheduleAutosave() {
    clearTimeout(this.autosaveTimer)
    if (!this.plugin.settings.autoSave) return
    this.autosaveTimer = setTimeout(() => { void this.save({ silent: true }) }, this.plugin.settings.autoSaveDelay)
  }

  async save(opts = {}) {
    const session = this.session
    if (!session || this.cancelConflict) return false
    return session.enqueue(async () => {
      if (this.session !== session) return false
      if (!session.dirty) return true
      try {
        let result = await session.commit()
        while (result.conflict !== undefined && this.session === session) {
          this.setSaveState(this.t().saveConflict)
          if (!opts.manual) return false
          const choice = await this.askConflict()
          if (this.session !== session) return false
          if (choice === 'reload') {
            const textBeforeReload = session.text
            const disk = await this.app.vault.read(session.file)
            if (this.session !== session) return false
            if (session.text !== textBeforeReload) {
              this.setSaveState(this.t().saveConflict)
              new Notice(this.t().conflictReloadNotice)
              return false
            }
            this.replaceFromDisk(session, disk)
            return true
          }
          if (choice !== 'overwrite') return false
          result = await session.commit(result.conflict)
        }
        if (this.session !== session) return false
        const t = this.t()
        this.setSaveState(session.dirty ? t.saveUnsaved : t.saveSaved)
        if (opts.manual && !session.dirty) new Notice(t.savedNotice(session.file.name))
        return !session.dirty
      } catch (err) {
        if (this.session === session) {
          this.setSaveState(this.t().saveFailed)
          if (!opts.silent) new Notice(this.t().saveFailedNotice(err.message))
        }
        return false
      }
    })
  }

  askConflict() {
    const t = this.t()
    return new Promise((resolve) => {
      const panel = this.conflictEl
      const finish = (value) => {
        this.cancelConflict = null
        panel.hidden = true
        panel.empty()
        if (this.session) this.editor?.focus()
        resolve(value)
      }
      panel.createEl('p', {
        attr: { role: 'alert' },
        text: t.conflictPrompt
      })
      const row = panel.createDiv({ cls: 'mda-modal-buttons' })
      const add = (label, value) => {
        const b = row.createEl('button', { text: label })
        b.onclick = () => finish(value)
        return b
      }
      add(t.conflictOverwrite, 'overwrite')
      add(t.conflictReload, 'reload')
      const cancel = add(t.cancel, null)
      this.cancelConflict = () => finish(null)
      panel.hidden = false
      cancel.focus()
    })
  }

  /* ---------------- 渲染 ---------------- */

  async readBib(src, file) {
    const bibPath = parseFrontMatter(src).bibPath
    if (!bibPath) return new Map()
    const local = resolveVaultFile(this.plugin.nodeFs(), this.plugin.nodePath(), this.plugin.vaultBasePath(), this.absPath(file.parent.path), bibPath)
    const f = local && this.app.vault.getFileByPath(local.rel)
    if (!f || f.extension.toLowerCase() !== 'bib') return new Map()
    if (this.bibCache?.file === f && this.bibCache.mtime === f.stat.mtime) return this.bibCache.bib
    try {
      const mtime = f.stat.mtime
      const bib = parseBib(await this.app.vault.read(f))
      this.bibCache = { file: f, mtime, bib }
      return bib
    } catch {
      return new Map()
    }
  }

  imageResolver(file, embed) {
    const fs = this.plugin.nodeFs()
    const path = this.plugin.nodePath()
    const base = this.plugin.vaultBasePath()
    const noteDir = this.absPath(file.parent.path)
    const cache = new Map()
    return (src) => {
      if (cache.has(src)) return cache.get(src)
      const image = resolveLocalImage(fs, path, base, noteDir, src)
      let result = null
      if (image) {
        const f = this.app.vault.getFileByPath(image.rel)
        if (f && !embed) result = this.app.vault.getResourcePath(f)
        if (f && embed) result = 'data:' + image.mime + ';base64,' + fs.readFileSync(image.abs).toString('base64')
      }
      cache.set(src, result)
      return result
    }
  }

  canPreview() {
    return this.ready && this.mode !== 'editor' && !this.previewEl.ownerDocument.hidden
      && this.previewEl.getClientRects().length > 0
  }

  async documentTemplate(src, file, doc, embed = false) {
    await this.plugin.ensureWasmLoaded()
    const bib = await this.readBib(src, file)
    return this.makeTemplate(src, file, doc, bib, embed)
  }

  makeTemplate(src, file, doc, bib, embed) {
    const t = this.t()
    return renderTemplate(src, {
      document: doc,
      bib,
      isZh: /[\u4e00-\u9fff]/.test(src),
      resolveImage: this.imageResolver(file, embed),
      missingCiteTip: t.missingCiteTip,
      imageUnavailable: t.imageUnavailable
    })
  }

  refreshLocale() {
    if (!this.ready) return
    const t = this.t()
    if (this.modeButtons) {
      if (this.modeButtons.split) this.modeButtons.split.setText(t.modeSplit)
      if (this.modeButtons.editor) this.modeButtons.editor.setText(t.modeEditor)
      if (this.modeButtons.preview) this.modeButtons.preview.setText(t.modePreview)
    }
    if (this.btnPdf && !this.busyPdf) { this.btnPdf.setText(t.btnPdf); this.btnPdf.title = t.btnPdfTitle }
    if (this.btnBook) { this.btnBook.setText(t.btnBook); this.btnBook.title = t.btnBookTitle }
    if (this.btnHtml) { this.btnHtml.setText(t.btnHtml); this.btnHtml.title = t.btnHtmlTitle }
    if (this.btnPrint) { this.btnPrint.setText(t.btnPrint); this.btnPrint.title = t.btnPrintTitle }
    if (this.btnReload) this.btnReload.title = t.btnReloadTitle
    if (this.btnOutline) this.btnOutline.title = t.btnOutlineTitle
    if (this.splitterEl) this.splitterEl.title = t.splitterTitle
    if (this.session) this.setSaveState(this.session.dirty ? t.saveUnsaved : t.saveSaved)
    else this.setStatus(t.statusReady)
    if (this.editor) {
      this.sidebarSource = undefined
      this.updateSidebar(this.editor.getValue())
      this.renderLabelGroups()
    }
  }

  async renderNow({ force = false } = {}) {
    if (!this.editor || !this.file || !this.ready) return
    clearTimeout(this.renderTimer)
    const token = ++this.renderToken
    const src = this.editor.getValue()
    const file = this.file
    const doc = this.previewEl.ownerDocument
    this.updateSidebar(src)
    if (!this.canPreview() || (!force && this.previewSource === src)) return
    const current = () => token === this.renderToken && this.canPreview()
    try {
      await this.plugin.ensureWasmLoaded()
      if (!current()) return
      const bib = await this.readBib(src, file)
      if (!current()) return
      this.hideRefTip()
      this.previewEl.replaceChildren(this.makeTemplate(src, file, doc, bib, false).content)
      this.previewSource = src
      this.buildPreviewIndex()
      this.renderLabelGroups()
      this.schedulePreviewLayout()
    } catch (err) {
      if (!current()) return
      this.previewSource = undefined
      this.previewEl.empty()
      const box = this.previewEl.createDiv({ cls: 'mda-render-error' })
      box.createEl('strong', { text: this.t().renderErrorTitle })
      box.createEl('pre', { text: err.message })
    }
  }

  /** 大纲里把 `**强调**` 与 `$公式$` 变成可读的样子（公式直接上 KaTeX）。 */
  fillOutlineText(el, text) {
    let s = String(text || '')
    s = s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^\*\*/, '').replace(/\*\*$/, '')
    s = s.replace(/\*([^*]+)\*/g, '$1')
    const parts = s.split(/(\$[^$]*\$)/g)
    for (const part of parts) {
      if (!part) continue
      if (part.length > 2 && part.startsWith('$') && part.endsWith('$')) {
        const span = el.createSpan({ cls: 'mda-outline-math' })
        try {
          katex.render(part.slice(1, -1), span, { throwOnError: false, strict: false, trust: false })
        } catch (e) {
          span.setText(part)
        }
      } else {
        el.appendText(part)
      }
    }
    return el
  }

  /** 把标签按前缀分组，顺序固定：章节、公式、定理、定义… */
  groupLabels(labels) {
    const map = new Map()
    const other = this.t().otherPrefix
    for (const l of labels) {
      const i = l.label.indexOf(':')
      const prefix = i >= 0 ? l.label.slice(0, i) : other
      const name = i >= 0 ? l.label.slice(i + 1) : l.label
      if (!map.has(prefix)) map.set(prefix, [])
      map.get(prefix).push({ label: l.label, name, line: l.line })
    }
    const order = [...PREFIX_ORDER, ...Array.from(map.keys()).filter((k) => !PREFIX_ORDER.includes(k))]
    return order.filter((k) => map.has(k)).map((k) => [k, map.get(k)])
  }

  /** 只重建标签区（折叠分组时不必重扫全文）。 */
  renderLabelGroups() {
    const el = this.labelSectionEl
    if (!el || !this.scan) return
    const t = this.t()
    el.empty()
    el.createDiv({ cls: 'mda-outline-sep', text: t.labelsHeader(this.scan.labels.length) })

    for (const [prefix, items] of this.groupLabels(this.scan.labels)) {
      const collapsed = this.collapsedGroups.has(prefix)
      const group = el.createDiv({ cls: 'mda-outline-group' })
      const head = group.createDiv({ cls: 'mda-outline-group-head' })
      head.createSpan({ cls: 'mda-caret', text: collapsed ? '▸' : '▾' })
      head.createSpan({ cls: 'mda-group-name', text: t.prefixNames[prefix] || prefix })
      head.createSpan({ cls: 'mda-group-count', text: String(items.length) })
      head.onclick = () => {
        if (collapsed) this.collapsedGroups.delete(prefix)
        else this.collapsedGroups.add(prefix)
        this.renderLabelGroups()
      }
      if (collapsed) continue

      for (const it of items) {
        const row = group.createDiv({ cls: 'mda-label-row' })
        const num = this.refNumberFor(it.label)
        if (num) row.createSpan({ cls: 'mda-label-num', text: num })
        const nameEl = row.createSpan({ cls: 'mda-label-name' })
        if (it.name) this.fillOutlineText(nameEl, it.name)
        else { nameEl.setText(t.unnamedLabel); row.addClass('is-empty') }
        row.title = t.labelRowTip(it.label, it.line)
        row.onclick = () => this.editor && this.editor.scrollToLine(it.line)

        const add = row.createSpan({ cls: 'mda-label-add', text: '@' })
        add.title = t.insertAtCursorTip(it.label)
        add.onclick = (ev) => {
          ev.stopPropagation()
          if (this.editor) this.editor.insertAtCursor('@' + it.label)
        }
      }
    }
  }

  updateSidebar(src) {
    if (this.sidebarSource === src) return
    this.sidebarSource = src
    const t = this.t()
    const scan = scanDocument(src)
    this.scan = scan
    this.outlineEl.empty()
    this.labelSectionEl = null

    if (!scan.headings.length && !scan.labels.length) {
      this.outlineEl.createDiv({ cls: 'mda-hint', text: t.outlineEmptyHint })
    } else {
      for (const h of scan.headings) {
        const item = this.outlineEl.createDiv({ cls: 'mda-outline-item lvl-' + h.level })
        this.fillOutlineText(item, h.text)
        item.title = t.lineTip(h.line)
        item.onclick = () => this.editor && this.editor.scrollToLine(h.line)
      }
      if (scan.labels.length) {
        this.labelSectionEl = this.outlineEl.createDiv({ cls: 'mda-label-section' })
        this.renderLabelGroups()
      }
    }

    this.statusWords.setText(t.statusWords(countWords(src)))
    const st = scan.stats
    const unresolved = scan.unresolved
    this.statusStats.setText(t.statsSummary(st, unresolved))
    this.statusStats.toggleClass('mda-warn', unresolved > 0)
  }

  /* ---------------- 标签快捷输入 ---------------- */

  /** 渲染后建一次 id 索引：标签大小写/标点不一致时也能查到编号。 */
  buildPreviewIndex() {
    this.previewIdMap = buildIdIndex(this.previewEl)
  }

  /**
   * 取某个标签在预览里的编号（§3 / (12) / 5），取不到就返回空串。
   * 注意渲染器**保留标签大小写**（`{#Lem:x}` → `id="Lem-x"`），
   * 所以这里用归一化后的索引查，而不是直接拼 id。
   */
  refNumberFor(label) {
    if (!this.previewEl) return ''
    if (!this.previewIdMap) this.buildPreviewIndex()
    const el = this.previewIdMap.get(normalizeLabelId(label))
    if (!el) return ''
    const eq = el.querySelector('.mdaequation-number')
    if (eq) return eq.textContent.trim()
    const head = el.querySelector('.mdaenv-header')
    if (head) {
      const m = /(\d+)\s*\.?\s*$/.exec(head.textContent.trim())
      if (m) return m[1]
    }
    const section = el.querySelector('.mdasection-number')
    if (section) return section.textContent.trim()
    const cap = el.querySelector('figcaption strong, caption strong')
    if (cap) {
      const m = /(\d+)/.exec(cap.textContent)
      if (m) return m[1]
    }
    return ''
  }

  /** `@` 补全的数据源：文档里所有标签 + 渲染出来的编号。 */
  buildRefItems() {
    const src = this.editor ? this.editor.getValue() : ''
    const scan = this.scan || scanDocument(src)
    return refItemsFromScan(scan, (ref) => this.refNumberFor(ref))
  }

  /**
   * Ctrl/Cmd+Shift+L：给光标所在行补标签。
   * 已有标签 → 选中标签正文（方便改名）；没有 → 追加并把预填文字选中。
   */
  insertLabel() {
    if (!this.editor) return false
    const view = this.editor.view
    const line = view.state.doc.lineAt(view.state.selection.main.head)
    const block = detectBlock(line.text)
    if (!block) {
      new Notice(this.t().notLabelableLine)
      return false
    }

    const selectBody = (targetLine, body) => {
      view.dispatch({
        selection: { anchor: targetLine.from + body[0], head: targetLine.from + body[1] },
        scrollIntoView: true
      })
      view.focus()
      return true
    }

    if (block.labelBody) return selectBody(line, block.labelBody)

    // 公式：标签挂在收尾的 $$ 行（多行块时光标可能还在开头）
    let target = line
    if (block.kind === 'equation') {
      const lines = []
      for (let i = 1; i <= view.state.doc.lines; i++) lines.push(view.state.doc.line(i).text)
      const close = findEquationCloseLine(lines, line.number - 1)
      if (close == null) return false
      target = view.state.doc.line(close + 1)
      const closeBlock = detectBlock(target.text)
      if (closeBlock && closeBlock.labelBody) return selectBody(target, closeBlock.labelBody)
    }

    const plan = planLabelInsertion(target.text, block)
    const at = target.from + plan.insertAt
    view.dispatch({
      changes: { from: at, to: at, insert: plan.insert },
      selection: selectionFor(target.from, plan),
      scrollIntoView: true
    })
    view.focus()
    return true
  }

  /** 一次性给所有缺标签的标题补上 `{#sec:…}`。 */
  addLabelsToAllHeadings() {
    if (!this.editor) return 0
    const view = this.editor.view
    const scan = scanDocument(this.editor.getValue())
    const headingLines = new Set(scan.headings.map((h) => h.line))
    const doc = view.state.doc
    const changes = []
    for (let n = 1; n <= doc.lines; n++) {
      if (!headingLines.has(n)) continue
      const line = doc.line(n)
      const block = detectBlock(line.text)
      if (!block || block.kind !== 'heading' || block.labelBody) continue
      const plan = planLabelInsertion(line.text, block)
      changes.push({ from: line.from + plan.insertAt, to: line.from + plan.insertAt, insert: plan.insert })
    }
    if (!changes.length) {
      new Notice(this.t().allHeadingsLabeled)
      return 0
    }
    view.dispatch({ changes })
    return changes.length
  }

  /* ---------------- 滚动同步 ---------------- */

  setupScrollSync() {
    if (!this.editor) return
    const ed = this.editor.view
    const onEditorScroll = () => {
      if (!this.plugin.settings.scrollSync || this.mode !== 'split' || this.syncing || !this.canPreview()) return
      this.syncing = true
      this.scrollTimer = setTimeout(() => { this.syncing = false }, 80)
      const top = ed.scrollDOM.scrollTop
      let line = 1
      try {
        const block = ed.lineBlockAtHeight(top)
        line = ed.state.doc.lineAt(block.from).number
      } catch (e) { line = 1 }
      this.previewScroll.scrollTop = Math.max(0, this.lineToPreviewY(line) - 8)
    }
    const onPreviewScroll = () => {
      if (!this.plugin.settings.scrollSync || this.mode !== 'split' || this.syncing || !this.canPreview()) return
      this.syncing = true
      this.scrollTimer = setTimeout(() => { this.syncing = false }, 80)
      const y = this.previewScroll.scrollTop + 8
      const line = this.previewYToLine(y)
      if (this.editor) this.editor.scrollToLineQuiet(line)
    }
    ed.scrollDOM.addEventListener('scroll', onEditorScroll, { passive: true })
    this.previewScroll.addEventListener('scroll', onPreviewScroll, { passive: true })
    this.removeEditorScroll = () => {
      ed.scrollDOM.removeEventListener('scroll', onEditorScroll)
      this.previewScroll.removeEventListener('scroll', onPreviewScroll)
    }
  }

  schedulePreviewLayout() {
    clearTimeout(this.layoutTimer)
    if (!this.canPreview()) return
    this.layoutTimer = setTimeout(() => {
      if (!this.canPreview()) return
      fitRenderedMath(this.previewEl)
      if (this.mode === 'split' && this.plugin.settings.scrollSync) this.rebuildSyncAnchors()
    }, 80)
  }

  rebuildSyncAnchors() {
    if (!this.scan) return
    const heads = Array.from(this.previewEl.querySelectorAll('h1, h2, h3, h4, h5, h6'))
    const list = []
    const n = Math.min(heads.length, this.scan.headings.length)
    for (let i = 0; i < n; i++) list.push({ line: this.scan.headings[i].line, el: heads[i] })
    const base = this.previewScroll.getBoundingClientRect().top
    list.forEach((a) => { a.y = a.el.getBoundingClientRect().top - base + this.previewScroll.scrollTop })
    this.syncAnchors = list
    this.syncEndY = this.previewScroll.scrollHeight
  }

  lineToPreviewY(line) {
    const a = this.syncAnchors
    if (!a || !a.length) return 0
    if (line <= a[0].line) return Math.max(0, a[0].y * (line / Math.max(1, a[0].line)))
    for (let i = 0; i < a.length - 1; i++) {
      const s0 = a[i]
      const s1 = a[i + 1]
      if (line <= s1.line) {
        const t = s1.line === s0.line ? 0 : (line - s0.line) / (s1.line - s0.line)
        return s0.y + t * (s1.y - s0.y)
      }
    }
    const last = a[a.length - 1]
    const total = this.editor ? this.editor.getLineCount() : last.line
    const t = Math.min(1, (line - last.line) / Math.max(1, total - last.line))
    return last.y + t * Math.max(0, (this.syncEndY || last.y) - last.y)
  }

  previewYToLine(y) {
    const a = this.syncAnchors
    if (!a || !a.length) return 1
    const total = this.editor ? this.editor.getLineCount() : 1
    if (y <= a[0].y) return Math.max(1, Math.round(a[0].line * (y / Math.max(1, a[0].y))))
    for (let i = 0; i < a.length - 1; i++) {
      const s0 = a[i]
      const s1 = a[i + 1]
      if (y <= s1.y) {
        const t = s1.y === s0.y ? 0 : (y - s0.y) / (s1.y - s0.y)
        return Math.round(s0.line + t * (s1.line - s0.line))
      }
    }
    const last = a[a.length - 1]
    const t = Math.min(1, Math.max(0, (y - last.y) / Math.max(1, (this.syncEndY || last.y) - last.y)))
    return Math.round(last.line + t * Math.max(0, total - last.line))
  }

  /* ---------------- 视图模式 / 状态 ---------------- */

  setMode(mode) {
    this.mode = mode
    this.applyMode()
    ++this.renderToken
    this.hideRefTip()
    void this.renderNow()
    this.schedulePreviewLayout()
  }

  cycleMode() {
    const order = ['split', 'editor', 'preview']
    this.setMode(order[(order.indexOf(this.mode) + 1) % order.length])
  }

  applyMode() {
    this.workspaceEl.removeClass('mode-split', 'mode-editor', 'mode-preview')
    this.workspaceEl.addClass('mode-' + this.mode)
    for (const [k, b] of Object.entries(this.modeButtons || {})) b.toggleClass('is-active', k === this.mode)
    // 单栏模式下不能让内联的 split 比例继续生效，否则编辑区只占一半宽
    if (this.mode === 'split') {
      this.applySplitRatio(this.splitRatio || this.plugin.settings.splitRatio || 0.5)
    } else if (this.editorPane) {
      this.editorPane.style.flex = '1 1 auto'
    }
  }

  /* ---------------- 大纲折叠 / 分栏拖动 ---------------- */

  toggleOutline() {
    this.plugin.settings.outlineVisible = !this.plugin.settings.outlineVisible
    this.applyOutlineVisibility()
    this.plugin.saveSettings()
    this.schedulePreviewLayout()
  }

  applyOutlineVisibility() {
    const show = this.plugin.settings.outlineVisible !== false
    if (!this.outlineEl) return
    this.outlineEl.toggleClass('is-collapsed', !show)
    if (this.btnOutline) this.btnOutline.toggleClass('is-active', show)
  }

  applySplitRatio(ratio, opts = {}) {
    const r = Math.min(0.85, Math.max(0.15, Number(ratio) || 0.5))
    this.splitRatio = r
    if (this.editorPane) this.editorPane.style.flex = '0 0 ' + (r * 100).toFixed(2) + '%'
    if (this.previewScroll) this.previewScroll.style.flex = '1 1 auto'
    if (opts.save) {
      this.plugin.settings.splitRatio = r
      this.plugin.saveSettings()
    }
  }

  bindWindow() {
    this.releaseWindow?.()
    const root = this.contentEl
    const doc = root.ownerDocument
    const win = doc.defaultView
    const showIfNeeded = () => {
      if (this.canPreview() && this.editor && this.previewSource !== this.editor.getValue()) void this.renderNow()
    }
    const refresh = () => {
      this.hideRefTip()
      showIfNeeded()
      this.schedulePreviewLayout()
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      this.hideRefTip()
      if (this.conflictEl.contains(event.target)) this.cancelConflict?.()
    }
    win.addEventListener('resize', refresh)
    doc.addEventListener('visibilitychange', refresh)
    doc.addEventListener('keydown', onKey)
    const observer = new win.IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) refresh()
    })
    observer.observe(this.previewScroll)
    const resize = new win.ResizeObserver(() => this.schedulePreviewLayout())
    resize.observe(this.previewScroll)
    this.releaseWindow = () => {
      observer.disconnect()
      resize.disconnect()
      win.removeEventListener('resize', refresh)
      doc.removeEventListener('visibilitychange', refresh)
      doc.removeEventListener('keydown', onKey)
      this.hideRefTip()
      this.tipEl?.remove()
      this.tipEl = null
      this.splitterEl.classList.remove('is-dragging')
      this.cancelPrint?.()
      clearTimeout(this.layoutTimer)
    }
  }

  setupSplitter() {
    const sp = this.splitterEl
    const end = () => {
      if (!sp.classList.contains('is-dragging')) return
      sp.classList.remove('is-dragging')
      this.applySplitRatio(this.splitRatio || 0.5, { save: true })
      this.schedulePreviewLayout()
    }

    this.registerDomEvent(sp, 'pointerdown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      sp.setPointerCapture(e.pointerId)
      sp.classList.add('is-dragging')
    })
    this.registerDomEvent(sp, 'pointermove', (e) => {
      if (!sp.hasPointerCapture(e.pointerId)) return
      const rect = this.workspaceEl.getBoundingClientRect()
      if (rect.width) this.applySplitRatio((e.clientX - rect.left) / rect.width)
    })
    this.registerDomEvent(sp, 'lostpointercapture', end)
    this.registerDomEvent(sp, 'dblclick', () => {
      this.applySplitRatio(0.5, { save: true })
      this.schedulePreviewLayout()
    })
  }

  setStatus(text, isError) {
    this.statusFile.setText(text)
    this.statusFile.toggleClass('mda-error', !!isError)
  }

  /* ---------------- 预览：锚点跳转 / 悬浮预览 ---------------- */

  findPreviewTarget(id) {
    return resolveRefTarget(this.previewEl, '#' + id)
  }

  /** 只滚动预览容器，绝不触发文档级锚点导航。 */
  scrollPreviewTo(el) {
    this.previewScroll.scrollTo({ top: scrollTopFor(el, this.previewScroll), behavior: 'smooth' })
    el.classList.add('mda-target-flash')
    clearTimeout(this.flashTimer)
    if (this.flashTarget !== el) this.flashTarget?.classList.remove('mda-target-flash')
    this.flashTarget = el
    this.flashTimer = setTimeout(() => { el.classList.remove('mda-target-flash'); this.flashTarget = null }, 1200)
    this.hideRefTip()
  }

  ensureTipEl() {
    if (this.tipEl) return this.tipEl
    const doc = this.previewEl.ownerDocument
    const el = doc.createElement('div')
    el.className = 'mda-ref-tip'
    // 挂到 body：锚在视图内容里会被 .view-content 的 overflow 裁掉
    doc.body.appendChild(el)
    this.tipEl = el
    return el
  }

  hideRefTip() {
    clearTimeout(this.tipShowTimer)
    clearTimeout(this.tipHideTimer)
    this.tipAnchor = null
    if (this.tipEl) this.tipEl.classList.remove('show')
  }

  /** 悬浮 `@thm:x` 时把被引用的定理/公式整体浮出来（与 Studio 的预览一致）。 */
  showRefTip(anchor) {
    if (!anchor || !this.canPreview() || !this.previewEl.contains(anchor)) return
    const doc = this.previewEl.ownerDocument
    const win = doc.defaultView
    const href = anchor.getAttribute('href') || ''
    const target = resolveRefTarget(this.previewEl, href)
    if (!target) return

    const block = target.closest('.mdatheorem-like') || target.closest('.mdaequation') ||
      target.closest('.mdafigure') || target.closest('.mdatable') || target
    const el = this.ensureTipEl()
    el.replaceChildren()
    const clone = block.cloneNode(true)
    clone.removeAttribute('id')
    clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
    const num = clone.querySelector('.mdaequation-number')
    if (num) num.remove()
    // 包一层 .mdadocument：mda 的排版样式都挂在这个作用域下，不包就成裸文本了
    const inner = doc.createElement('article')
    inner.className = 'mdadocument'
    inner.appendChild(clone)
    el.appendChild(inner)

    el.style.left = '0px'
    el.style.top = '0px'
    el.classList.add('show')

    const r = anchor.getBoundingClientRect()
    const pos = tipPosition(r, el.offsetWidth, el.offsetHeight, {
      width: win.innerWidth,
      height: win.innerHeight
    })
    el.style.left = pos.left + 'px'
    el.style.top = pos.top + 'px'
    this.tipAnchor = anchor
  }

  setupPreviewInteractions() {
    const pv = this.previewScroll

    // 捕获阶段拦下：Obsidian 的全局链接处理拿不到这次点击，
    // 也就不会把 `#thm-x` 当成文档锚点做整页跳转（那正是"抹不掉的空白"的来源）。
    pv.addEventListener('click', (e) => {
      const a = e.target?.closest?.('a[href]')
      if (!a) return
      const href = a.getAttribute('href').trim()
      e.preventDefault()
      e.stopPropagation()
      if (href.startsWith('#')) {
        const target = resolveRefTarget(this.previewEl, href)
        if (target) this.scrollPreviewTo(target)
      } else {
        pv.ownerDocument.defaultView.open(href, '_blank', 'noopener,noreferrer')
      }
    }, true)

    pv.addEventListener('mouseover', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a.mdaref[href^="#"]') : null
      if (!a || a === this.tipAnchor) return
      clearTimeout(this.tipHideTimer)
      clearTimeout(this.tipShowTimer)
      this.tipShowTimer = setTimeout(() => this.showRefTip(a), 220)
    })

    pv.addEventListener('mouseout', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a.mdaref[href^="#"]') : null
      if (!a) return
      if (e.relatedTarget && a.contains(e.relatedTarget)) return
      clearTimeout(this.tipShowTimer)
      this.tipHideTimer = setTimeout(() => this.hideRefTip(), 140)
    })

    pv.addEventListener('scroll', () => this.hideRefTip(), { passive: true })

  }

  setSaveState(text) {
    this.statusSave.setText(text)
  }

  /* ---------------- 导出 ---------------- */

  async exportPdf() {
    const t = this.t()
    const file = this.file
    if (!file || !this.editor) { new Notice(t.openFileFirst); return }
    if (this.busyPdf) return
    const src = this.editor.getValue()
    this.busyPdf = true
    this.btnPdf.setText(t.compilingBtn)
    this.btnPdf.disabled = true
    const notice = new Notice(t.compilingNotice, 0)
    try {
      if (!await this.plugin.confirmLatex(this.contentEl.ownerDocument)) { notice.hide(); return }
      const bib = await this.readBib(src, file)
      const { tex, jobname } = buildArticleTex(src, { fallbackTitle: file.basename, bib })
      const noteDirAbs = this.absPath(file.parent.path)
      const images = referencedImages(src, noteDirAbs, this.plugin.vaultBasePath())
      const { pdf, tmpDir } = await compileTex({
        tex, jobname, images, latexPath: this.plugin.settings.latexPath
      })

      if (this.plugin.settings.pdfOutput === 'temp') {
        notice.hide()
        this.plugin.openPath(pdf)
        new Notice(t.pdfTempGenerated(pdf))
        return
      }
      const target = this.absPath(file.path).replace(/\.(mda|md)$/i, '.pdf')
      this.assertExportPath(target)
      collectPdf(pdf, target, { tmpDir })
      notice.hide()
      new Notice(t.pdfGenerated(this.relPath(target)))
      this.openInApp(target)
    } catch (e) {
      notice.hide()
      this.reportLatexError(e)
    } finally {
      this.busyPdf = false
      this.btnPdf.setText(t.btnPdf)
      this.btnPdf.disabled = false
    }
  }

  reportLatexError(e) {
    const t = this.t()
    if (e instanceof LatexError) {
      const msg = e.detail ? e.message + '\n\n' + e.detail : e.message
      const { content, close } = this.plugin.showDialog(this.contentEl.ownerDocument, t.pdfFailedTitle)
      content.createEl('pre', { cls: 'mda-latex-error', text: msg })
      const row = content.createDiv({ cls: 'mda-modal-buttons' })
      if (e.tmpDir) {
        const b = row.createEl('button', { text: t.openBuildDir })
        b.onclick = () => { this.plugin.openPath(e.tmpDir) }
      }
      row.createEl('button', { text: t.close }).onclick = close
    } else {
      new Notice(t.pdfFailedNotice(e && e.message ? e.message : e))
    }
  }

  async exportHtml() {
    const t = this.t()
    const file = this.file
    if (!file || !this.editor) return
    const src = this.editor.getValue()
    const doc = this.contentEl.ownerDocument
    try {
      const template = await this.documentTemplate(src, file, doc, true)
      const css = await this.plugin.getExportCss()
      const title = parseFrontMatter(src).title || file.basename
      const html = standaloneHtml(title, css, template.innerHTML, /[\u4e00-\u9fff]/.test(src))
      const target = this.absPath(file.path).replace(/\.(mda|md)$/i, '.html')
      this.assertExportPath(target)
      this.plugin.nodeFs().writeFileSync(target, html, 'utf8')
      new Notice(t.htmlExported(this.relPath(target)))
      this.openInApp(target)
    } catch (err) {
      new Notice(t.exportFailed(err.message))
    }
  }

  async printPreview() {
    const t = this.t()
    const file = this.file
    if (!file || !this.editor) return
    const src = this.editor.getValue()
    const doc = this.contentEl.ownerDocument
    try {
      const template = await this.documentTemplate(src, file, doc, true)
      const css = await this.plugin.getExportCss()
      if (!this.ready || this.file !== file || this.contentEl.ownerDocument !== doc) return
      this.cancelPrint?.()
      const printCss = '@page{size:A4;margin:18mm 16mm} .mdadocument{max-width:none!important;padding:0!important} body{--background-primary:#fff}'
      const iframe = doc.createElement('iframe')
      iframe.className = 'mda-print-frame'
      const cleanup = () => {
        clearTimeout(timeout)
        iframe.remove()
        if (this.cancelPrint === cleanup) this.cancelPrint = null
      }
      const timeout = setTimeout(cleanup, 60000)
      this.cancelPrint = cleanup
      iframe.onload = async () => {
        const win = iframe.contentWindow
        try {
          await win.document.fonts.ready
          if (!iframe.isConnected) return
          win.addEventListener('afterprint', cleanup, { once: true })
          win.print()
        } catch (err) {
          cleanup()
          new Notice(t.printFailed(err.message))
        }
      }
      iframe.srcdoc = standaloneHtml(file.basename, css + '\n' + printCss, template.innerHTML, /[\u4e00-\u9fff]/.test(src))
      doc.body.appendChild(iframe)
    } catch (err) {
      new Notice(t.printFailed(err.message))
    }
  }

  /* ---------------- 路径工具 ---------------- */

  assertExportPath(target) {
    assertLocalOutput(this.plugin.nodeFs(), this.plugin.nodePath(), this.plugin.vaultBasePath(), target)
  }

  absPath(vaultRel) {
    const base = this.plugin.vaultBasePath()
    const path = this.plugin.nodePath()
    return path.join(base, vaultRel.split('/').join(path.sep))
  }

  relPath(abs) {
    const base = this.plugin.vaultBasePath()
    const path = this.plugin.nodePath()
    return path.relative(base, abs).split(path.sep).join('/')
  }

  openInApp(abs) {
    const rel = this.relPath(abs)
    const f = this.app.vault.getAbstractFileByPath(rel)
    if (f) this.app.workspace.openLinkText(rel, '', false)
    else this.plugin.openPath(abs)
  }
}
