import { Notice, normalizePath } from 'obsidian'

export async function createMdaFile(vault, folder, input, contents = '', t) {
  const fallback = t ? t.defaultFileName : 'Untitled'
  const invalidMsg = t ? t.invalidFileName : 'Enter a valid file name without path separators or special characters.'
  const name = input.trim().replace(/\.mda$/i, '') || fallback
  if (/[/\\:*?"<>|\u0000-\u001f]|^[.]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    throw new Error(invalidMsg)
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
  const t = plugin.t()
  const { content, close } = plugin.showDialog(doc, t.newNoteTitle)
  content.createEl('p', { text: t.saveTo(folder) })
  const form = content.createEl('form')
  const label = form.createEl('label', { text: t.fileNameLabel })
  const name = label.createEl('input', { attr: { placeholder: t.defaultFileName, type: 'text' } })
  const error = form.createEl('p', { attr: { role: 'status' } })
  const row = form.createDiv({ cls: 'mda-modal-buttons' })
  const cancel = row.createEl('button', { text: t.cancel, type: 'button' })
  cancel.onclick = close
  const button = row.createEl('button', { text: t.create, cls: 'mod-cta', type: 'submit' })
  form.onsubmit = async (event) => {
    event.preventDefault()
    if (button.disabled) return
    button.disabled = true
    let file
    try {
      file = await createMdaFile(plugin.app.vault, folder, name.value, '', t)
    } catch (err) {
      error.setText(err.message)
      button.disabled = false
      return
    }
    close()
    try { await plugin.openInMdaView(file, { focus: true }) }
    catch { new Notice(t.noteCreatedFallback(file.path)) }
  }
  name.focus()
}
