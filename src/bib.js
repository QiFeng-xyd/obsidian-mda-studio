/**
 * BibTeX 解析与条目格式化（从 Studio 的 app.js 原样搬过来）。
 * WASM 渲染器不支持读文件，所以 `[@key]` 的编号与文献表由这一层生成。
 */

export function parseBib(text) {
  const entries = new Map()
  const re = /@(\w+)\s*[{(]\s*([^,\s]+)\s*,/g
  let m
  while ((m = re.exec(text))) {
    const type = m[1].toLowerCase()
    if (type === 'comment' || type === 'string' || type === 'preamble') continue
    const key = m[2]
    const start = re.lastIndex
    let depth = 1
    let i = start
    while (i < text.length && depth > 0) {
      const c = text[i]
      if (c === '{') depth++
      else if (c === '}') depth--
      i++
    }
    entries.set(key, Object.assign({ type, key }, parseBibFields(text.slice(start, i - 1))))
    re.lastIndex = i
  }
  return entries
}

function parseBibFields(body) {
  const fields = {}
  let i = 0
  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i])) i++
    const m = /^([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*/.exec(body.slice(i))
    if (!m) break
    i += m[0].length
    let value = ''
    if (body[i] === '{') {
      let depth = 0
      const start = i
      while (i < body.length) {
        if (body[i] === '{') depth++
        else if (body[i] === '}') { depth--; if (depth === 0) { i++; break } }
        i++
      }
      value = body.slice(start + 1, i - 1)
    } else if (body[i] === '"') {
      i++
      const start = i
      while (i < body.length && body[i] !== '"') { if (body[i] === '\\') i++; i++ }
      value = body.slice(start, i)
      i++
    } else {
      const start = i
      while (i < body.length && !/[,}\n]/.test(body[i])) i++
      value = body.slice(start, i)
    }
    fields[m[1].toLowerCase()] = value
      .replace(/[{}]/g, '').replace(/\\&/g, '&').replace(/\\%/g, '%')
      .replace(/---/g, '—').replace(/--/g, '–').replace(/\s+/g, ' ').trim()
  }
  return fields
}

function formatPersonName(name) {
  const n = String(name || '').trim()
  if (!n) return ''
  if (n.indexOf(',') !== -1) {
    const parts = n.split(',').map((s) => s.trim())
    const first = (parts[1] || '').split(/\s+/).filter(Boolean).map((p) => p[0] + '.').join(' ')
    return first ? parts[0] + ', ' + first : parts[0]
  }
  const parts = n.split(/\s+/)
  if (parts.length === 1) return n
  const last = parts.pop()
  return last + ', ' + parts.map((p) => p[0] + '.').join(' ')
}

export function formatBibEntry(e) {
  const authors = (e.author || e.editor || '').split(/\s+and\s+/).filter(Boolean).map(formatPersonName)
  let authorStr = ''
  if (authors.length === 1) authorStr = authors[0]
  else if (authors.length === 2) authorStr = authors[0] + ' & ' + authors[1]
  else if (authors.length > 2) authorStr = authors.slice(0, -1).join(', ') + ', & ' + authors[authors.length - 1]
  const title = e.title ? e.title.replace(/\.$/, '') : ''
  const venue = e.journal || e.booktitle || e.publisher || ''
  const year = e.year || ''
  const bits = []
  if (authorStr) bits.push(authorStr + (authorStr.endsWith('.') ? '' : '.'))
  if (title) bits.push(title + '.')
  if (venue) bits.push(venue + (year ? ', ' + year : '') + '.')
  else if (year) bits.push(year + '.')
  if (e.doi) bits.push('DOI: ' + e.doi + '.')
  else if (e.url) bits.push(e.url)
  return bits.join(' ')
}
