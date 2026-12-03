import { Notice } from 'obsidian'
import { buildBookTex, referencedImages, compileTex, collectPdf, LatexError } from './latex.js'

/**
 * 打印成册：勾选当前目录的若干 .mda / .md，调整章序，填书名后合成一本 PDF。
 *
 * 版式与 Studio 的「打印成册」同源（tools/mdabook.mjs 的 ctexbook + tcolorbox 模板），
 * 区别是编译发生在系统临时目录，vault 里只落下最终的 <书名>.pdf。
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
    const { content: contentEl, close } = this.plugin.showDialog(this.view.contentEl.ownerDocument, '打印成册')
    this.contentEl = contentEl
    this.close = close

    const note = this.view.file
    if (!note) { contentEl.createEl('p', { text: '请先打开一篇 .mda 文档。' }); return }
    const dir = note.parent.path
    this.dir = dir

    const files = this.app.vault.getFiles()
      .filter((f) => f.parent && f.parent.path === dir && /\.(mda|md)$/i.test(f.name))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh'))
    this.items = files.map((f) => ({ file: f, name: f.name, checked: false }))

    contentEl.createEl('p', {
      cls: 'setting-item-description',
      text: '勾选要收录的文档，用 ↑ ↓ 调整章序；每篇一章、章章新起一页，自动编号与目录。编译在临时目录进行，vault 里只留下最终的 PDF。'
    })

    if (!this.items.length) {
      contentEl.createEl('p', { text: '当前目录没有 .mda / .md 文件。' })
      return
    }

    const folder = dir.split('/').pop() || '讲义'
    const titleInput = contentEl.createEl('input', { cls: 'mda-input', attr: { placeholder: '书名（同时作为 PDF 文件名）', value: folder } })
    this.titleInput = titleInput
    const meta = contentEl.createDiv({ cls: 'mda-book-meta' })
    const subInput = meta.createEl('input', { cls: 'mda-input', attr: { placeholder: '副标题（可留空）' } })
    const now = new Date()
    const dateInput = meta.createEl('input', { cls: 'mda-input mda-book-date', attr: { placeholder: '2026 年 11 月', value: now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月' } })
    this.subInput = subInput
    this.dateInput = dateInput

    this.listEl = contentEl.createEl('ul', { cls: 'mda-book-list' })
    this.countEl = contentEl.createDiv({ cls: 'mda-book-count' })

    const tools = contentEl.createDiv({ cls: 'mda-book-tools' })
    const all = tools.createEl('button', { text: '全选' })
    all.onclick = () => { this.items.forEach((i) => { i.checked = true }); this.renderList() }
    const none = tools.createEl('button', { text: '全不选' })
    none.onclick = () => { this.items.forEach((i) => { i.checked = false }); this.renderList() }

    const buttons = contentEl.createDiv({ cls: 'mda-modal-buttons' })
    const cancel = buttons.createEl('button', { text: '取消' })
    cancel.onclick = () => this.close()
    this.okBtn = buttons.createEl('button', { cls: 'mod-cta', text: '生成 PDF' })
    this.okBtn.onclick = () => this.build()

    this.renderList()
  }

  renderList() {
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
      up.onclick = () => { const t = this.items; [t[i - 1], t[i]] = [t[i], t[i - 1]]; this.renderList() }
      const down = ord.createEl('button', { text: '↓' })
      down.disabled = i === this.items.length - 1
      down.onclick = () => { const t = this.items; [t[i], t[i + 1]] = [t[i + 1], t[i]]; this.renderList() }
    })
    const n = this.items.filter((x) => x.checked).length
    this.countEl.setText('已选 ' + n + ' 篇')
  }

  async build() {
    if (this.busy) return
    const picked = this.items.filter((x) => x.checked)
    if (!picked.length) { new Notice('请至少勾选一篇文档'); return }
    const title = (this.titleInput.value || '').trim() || '讲义'
    const subtitle = (this.subInput.value || '').trim()
    const date = (this.dateInput.value || '').trim()

    this.busy = true
    this.okBtn.setText('生成中…')
    this.okBtn.disabled = true
    const notice = new Notice('正在合并并编译，可能需要 1–2 分钟…', 0)

    try {
      if (!await this.plugin.confirmLatex(this.view.contentEl.ownerDocument)) return
      const files = []
      for (const it of picked) {
        files.push({
          name: it.file.name,
          src: this.view.file === it.file && this.view.editor
            ? this.view.editor.getValue()
            : await this.app.vault.read(it.file)
        })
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
      new Notice('已生成《' + title + '》：' + this.view.relPath(target) + '（' + chapters + ' 章）')
      this.close()
      this.view.openInApp(target)
    } catch (e) {
      if (e instanceof LatexError) {
        this.contentEl.querySelector('.mda-book-error')?.remove()
        const box = this.contentEl.createDiv({ cls: 'mda-book-error' })
        box.createEl('strong', { text: e.message })
        box.createEl('pre', { text: e.detail || '' })
        if (e.tmpDir) {
          const b = box.createEl('button', { text: '打开编译目录（看 .log）' })
          b.onclick = () => this.plugin.openPath(e.tmpDir)
        }
      } else {
        new Notice('成书失败：' + (e && e.message ? e.message : e))
      }
    } finally {
      notice.hide()
      this.busy = false
      this.okBtn.setText('生成 PDF')
      this.okBtn.disabled = false
    }
  }

}
