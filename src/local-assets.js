const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' }

/** Resolve only real files within the vault, including when a path crosses a symlink. */
export function resolveVaultFile(fs, path, vaultDir, noteDir, reference) {
  let relative
  try { relative = decodeURIComponent(reference).replace(/\\/g, '/') } catch { return null }
  if (/^(?:\/|[a-z][\w+.-]*:)|[\x00-\x1f]/i.test(relative)) return null
  const beneath = (root, target) => {
    const rel = path.relative(root, target)
    return !!rel && !path.isAbsolute(rel) && rel.split(path.sep).every((part) => !part.startsWith('.'))
  }
  try {
    const base = path.resolve(vaultDir)
    const requested = path.resolve(noteDir, relative)
    if (!beneath(base, requested)) return null
    const root = fs.realpathSync(base)
    const abs = fs.realpathSync(requested)
    if (!beneath(root, abs) || !fs.statSync(abs).isFile()) return null
    return { abs, rel: path.relative(base, requested).split(path.sep).join('/') }
  } catch {
    return null
  }
}

export function resolveLocalImage(fs, path, vaultDir, noteDir, reference) {
  const image = resolveVaultFile(fs, path, vaultDir, noteDir, reference)
  if (!image) return null
  const ext = path.extname(image.rel).slice(1).toLowerCase()
  return Object.hasOwn(MIME, ext) ? { ...image, mime: MIME[ext] } : null
}

export function assertLocalOutput(fs, path, vaultDir, target) {
  const base = fs.realpathSync(vaultDir)
  const parent = fs.realpathSync(path.dirname(target))
  const relative = path.relative(base, parent)
  if (path.isAbsolute(relative) || relative.split(path.sep).some((part) => part.startsWith('.'))) {
    throw new Error('导出位置不在库内。')
  }
  try {
    if (!fs.lstatSync(target).isFile()) throw new Error('导出位置不是普通文件。')
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
}
