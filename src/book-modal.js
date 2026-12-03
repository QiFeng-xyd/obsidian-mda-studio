import { Notice } from 'obsidian'
import { buildBookTex, referencedImages, compileTex, collectPdf, LatexError } from './latex.js'

/**
 * 打印成册：勾选当前目录的若干 .mda / .md，调整章序，填书名后合成一本 PDF。
 */
export class BookModal {
  constructor(view, plugin) {
    this.app = plugin.app
    this.view = view
    this.plugin = plugin
    this.items = []
    this.dir = ''
    this.busy = false
  }

  open() {
    const t = this.plugin.t()
    const locale = this.plugin.locale()
    const { content: contentEl, close } = this.plugin.showDialog(this.view.contentEl.ownerDocument, t.bookTitle)
    this.contentEl = contentEl
    this.close = close

    const note = this.view.file
    if (!note) { contentEl.createEl('p', { text: t.bookOpenNoteFirst }); return }
    const dir = note.parent.path
    this.dir = dir

    const files = this.app.vault.getFiles()
      .filter((f) => f.parent && f.parent.path === dir && /\.(mda|md)$/i.test(f.name))
      .sort((a, b) => a.name.localeCompare(b.name, locale === 'zh' ? 'zh' : 'en'))
    this.items = files.map((f) => ({ file: f, name: f.name, checked: false }))

    contentEl.createEl('p', {
      cls: 'setting-item-description',
      text: t.bookDesc
    })

    if (!this.items.length) {
      contentEl.createEl('p', { text: t.bookNoFiles })
      return
    }

    const folder = dir.split('/').pop() || t.bookDefaultTitle
    const titleInput = contentEl.createEl('input', { cls: 'mda-input', attr: { placeholder: t.bookTitlePlaceholder, value: folder } })
    this.titleInput = titleInput
    const meta = contentEl.createDiv({ cls: 'mda-book-meta' })
    const subInput = meta.createEl('input', { cls: 'mda-input', attr: { placeholder: t.bookSubtitlePlaceholder } })
    const now = new Date()
    const dateDefault = t.bookDateDefault(now.getFullYear(), now.getMonth() + 1)
    const dateInput = meta.createEl('input', { cls: 'mda-input mda-book-date', attr: { placeholder: dateDefault, value: dateDefault } })
    this.subInput = subInput
    this.dateInput = dateInput

    this.listEl = contentEl.createEl('ul', { cls: 'mda-book-list' })
    this.countEl = contentEl.createDiv({ cls: 'mda-book-count' })

    const tools = contentEl.createDiv({ cls: 'mda-book-tools' })
    const all = tools.createEl('button', { text: t.bookSelectAll })
    all.onclick = () => { this.items.forEach((i) => { i.checked = true }); this.renderList() }
    const none = tools.createEl('button', { text: t.bookSelectNone })
    none.onclick = () => { this.items.forEach((i) => { i.checked = false }); this.renderList() }

    const buttons = contentEl.createDiv({ cls: 'mda-modal-buttons' })
    const cancel = buttons.createEl('button', { text: t.cancel })
    cancel.onclick = () => this.close()
    this.okBtn = buttons.createEl('button', { cls: 'mod-cta', text: t.bookGeneratePdf })
    this.okBtn.onclick = () => this.build()

    this.renderList()
  }

  renderList() {
    const t = this.plugin.t()
    const ul = this.listEl
    ul.empty()
    let order = 0
    this.items.forEach((it, i) => {
      const li = ul.createEl('li', { cls: 'mda-book-item' })
      const cb = li.createEl('input', { type: 'checkbox' })
      cb.checked = it.checked
      cb.onchange = () => { it.checked = cb.checked; this.renderList() }
      if (it.checked) li.createSpan({ cls: 'mda-book-idx', text: String(++order) })
      else li.createSpan({ cls: 'mda-book-idx', text: '' })
      li.createSpan({ cls: 'mda-book-name', text: it.name, attr: { title: it.file.path } })
      const ord = li.createDiv({ cls: 'mda-book-ord' })
      const up = ord.createEl('button', { text: '↑' })
      up.disabled = i === 0
      up.onclick = () => { const arr = this.items; [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; this.renderList() }
      const down = ord.createEl('button', { text: '↓' })
      down.disabled = i === this.items.length - 1
      down.onclick = () => { const arr = this.items; [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; this.renderList() }
    })
    const n = this.items.filter((x) => x.checked).length
    this.countEl.setText(t.bookSelectedCount(n))
  }

  async build() {
    if (this.busy) return
    const t = this.plugin.t()
    const picked = this.items.filter((x) => x.checked)
    if (!picked.length) { new Notice(t.bookPickOne); return }
    const title = (this.titleInput.value || '').trim() || t.bookDefaultTitle
    const subtitle = (this.subInput.value || '').trim()
    const date = (this.dateInput.value || '').trim()

    this.busy = true
    this.okBtn.setText(t.bookBuildingBtn)
    this.okBtn.disabled = true
    const notice = new Notice(t.bookBuildingNotice, 0)

    try {
      if (!await this.plugin.confirmLatex(this.view.contentEl.ownerDocument)) return
      const files = []
      for (const it of picked) {
        const src = this.view.file === it.file && this.view.editor
          ? this.view.editor.getValue()
          : await this.app.vault.read(it.file)
        const bib = await this.view.readBib(src, it.file)
        files.push({ name: it.file.name, src, bib })
      }
      const { tex, chapters } = buildBookTex({ title, subtitle, date, files })

      // 图片：把各篇引用到的图都收进来（同目录的 assets 是常见布局）
      const images = []
      const seen = new Set()
      for (const { src } of files) {
        for (const img of referencedImages(src, this.view.absPath(this.dir), this.plugin.vaultBasePath())) {
          if (seen.has(img.name)) continue
          seen.add(img.name)
          images.push(img)
        }
      }

      const { pdf, tmpDir } = await compileTex({
        tex,
        jobname: 'book',
        images,
        latexPath: this.plugin.settings.latexPath
      })

      const safeTitle = title.replace(/[\\/:*?"<>|]/g, '-')
      const target = this.view.absPath((this.dir ? this.dir + '/' : '') + safeTitle + '.pdf')
      this.view.assertExportPath(target)
      collectPdf(pdf, target, { tmpDir })

      notice.hide()
      new Notice(t.bookSuccess(title, this.view.relPath(target), chapters))
      this.close()
      this.view.openInApp(target)
    } catch (e) {
      if (e instanceof LatexError) {
        this.contentEl.querySelector('.mda-book-error')?.remove()
        const box = this.contentEl.createDiv({ cls: 'mda-book-error' })
        box.createEl('strong', { text: e.message })
        box.createEl('pre', { text: e.detail || '' })
        if (e.tmpDir) {
          const b = box.createEl('button', { text: t.openBuildDir })
          b.onclick = () => this.plugin.openPath(e.tmpDir)
        }
      } else {
        new Notice(t.bookFailedNotice(e && e.message ? e.message : e))
      }
    } finally {
      notice.hide()
      this.busy = false
      this.okBtn.setText(t.bookGeneratePdf)
      this.okBtn.disabled = false
    }
  }
}
