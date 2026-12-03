/** Mount the prompt in the originating window, not whichever window the host last focused. */
export function openDialog(doc, title, onClose = () => {}) {
  const dialog = doc.createElement('dialog')
  dialog.className = 'mda-dialog'
  dialog.setAttribute('aria-label', title)
  dialog.createEl('h2', { text: title })
  const content = dialog.createDiv()
  const win = doc.defaultView
  const finish = () => {
    win.removeEventListener('pagehide', finish)
    dialog.removeEventListener('close', finish)
    dialog.remove()
    onClose()
  }
  dialog.addEventListener('close', finish, { once: true })
  win.addEventListener('pagehide', finish, { once: true })
  doc.body.append(dialog)
  dialog.showModal()
  return { dialog, content, close: () => dialog.close() }
}
