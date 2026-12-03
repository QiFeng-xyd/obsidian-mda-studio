import { Notice, normalizePath } from 'obsidian'

export async function createMdaFile(vault, folder, input, contents = '') {
  const name = input.trim().replace(/\.mda$/i, '') || '未命名'
  if (/[/\\:*?"<>|\u0000-\u001f]|^[.]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    throw new Error('请输入有效的文件名，不要包含路径或特殊字符。')
  }
  for (let i = 1; ; i++) {
    const path = normalizePath((folder && folder !== '/' ? folder + '/' : '') + name + (i === 1 ? '' : ' ' + i) + '.mda')
    if (vault.getAbstractFileByPath(path)) continue
    try {
      return await vault.create(path, contents)
    } catch (err) {
      if (!vault.getAbstractFileByPath(path)) throw err
    }
  }
}

export function promptForMdaFile(plugin, doc, folder) {
  const { content, close } = plugin.showDialog(doc, '新建 MDA 笔记')
  content.createEl('p', { text: '保存到：' + (folder || '/') })
  const form = content.createEl('form')
  const label = form.createEl('label', { text: '文件名' })
  const name = label.createEl('input', { attr: { placeholder: '未命名', type: 'text' } })
  const error = form.createEl('p', { attr: { role: 'status' } })
  const row = form.createDiv({ cls: 'mda-modal-buttons' })
  const cancel = row.createEl('button', { text: '取消', type: 'button' })
  cancel.onclick = close
  const button = row.createEl('button', { text: '创建', cls: 'mod-cta', type: 'submit' })
  form.onsubmit = async (event) => {
    event.preventDefault()
    if (button.disabled) return
    button.disabled = true
    let file
    try {
      file = await createMdaFile(plugin.app.vault, folder, name.value)
    } catch (err) {
      error.setText(err.message)
      button.disabled = false
      return
    }
    close()
    try { await plugin.openInMdaView(file, { focus: true }) }
    catch { new Notice('笔记已创建：' + file.path + '，请从文件树打开。') }
  }
  name.focus()
}
