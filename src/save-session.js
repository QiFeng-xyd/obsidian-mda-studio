const normalize = (text) => text.replace(/\r\n?/g, '\n')

/** One editing session. Vault.process serializes the comparison and write across leaves. */
export class SaveSession {
  constructor(vault, file, initial) {
    Object.assign(this, { vault, file, baseline: initial, text: normalize(initial), tail: Promise.resolve() })
  }

  get dirty() { return this.text !== normalize(this.baseline) }

  enqueue(fn) {
    const next = this.tail.then(fn)
    this.tail = next.catch(() => {})
    return next
  }

  commit(expected = this.baseline) {
    const snapshot = this.text
    const output = /\r\n/.test(expected) ? snapshot.replace(/\n/g, '\r\n') : snapshot
    let conflict
    const stop = new Error('The file changed before it could be saved')
    return this.vault.process(this.file, (disk) => {
      if (disk === output) throw stop // no write or modify event needed
      if (disk !== expected) { conflict = disk; throw stop }
      return output
    }).catch((err) => {
      if (err !== stop) throw err
    }).then(() => {
      if (conflict !== undefined) return { conflict }
      this.baseline = output
      return { saved: true }
    })
  }
}
