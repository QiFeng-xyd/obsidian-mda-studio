const TAGS = new Set(('a abbr article b blockquote br caption cite code col colgroup dd del details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img kbd li mark ol p pre q s samp section small span strong sub summary sup table tbody td th thead tfoot tr u ul var').split(' '))
const ATTRS = new Set(['class', 'id', 'title', 'alt', 'aria-label', 'colspan', 'rowspan', 'align', 'start', 'open'])
const DOC_CLASS = /^(?:mda[\w-]*|math|display|inline|language-[\w-]+|(?:footnote|task-list)[\w-]*)$/

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** Untrusted markup stays inside an inert template until only allowed nodes remain. */
export function cleanDocument(root, resolveImage, opts = {}) {
  const missingImageText = opts.imageUnavailable || '图片不可用'
  for (const element of root.querySelectorAll('*')) {
    const tag = element.localName
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !TAGS.has(tag)) {
      element.remove()
      continue
    }
    if (!root.contains(element)) continue
    for (const { name, value } of Array.from(element.attributes)) {
      if (name === 'class') {
        const classes = value.split(/\s+/).filter((token) => DOC_CLASS.test(token))
        if (classes.length) element.className = classes.join(' ')
        else element.removeAttribute(name)
        continue
      }
      if (ATTRS.has(name)) continue
      if (tag === 'a' && name === 'href' && /^(?:#|https?:\/\/|mailto:)/i.test(value.trim())) continue
      if (tag === 'img' && name === 'src') {
        const safe = resolveImage?.(value)
        if (safe) { element.setAttribute(name, safe); continue }
      }
      element.removeAttribute(name)
    }
    if (tag === 'img' && !element.hasAttribute('src')) {
      const alt = element.getAttribute('alt')
      element.replaceWith(element.ownerDocument.createTextNode(alt ? '[' + alt + ']' : '[' + missingImageText + ']'))
    }
    if (tag === 'a' && element.hasAttribute('href') && !element.getAttribute('href').trim().startsWith('#')) {
      element.setAttribute('target', '_blank')
      element.setAttribute('rel', 'noopener noreferrer')
    }
  }
}

export function standaloneHtml(title, css, body, isZh) {
  return [
    '<!doctype html><html lang="' + (isZh ? 'zh-CN' : 'en') + '"><head><meta charset="UTF-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`,
    '<title>' + escapeHtml(title) + '</title><style>',
    css,
    'body{background:#fff;margin:0;padding:0;}.mdadocument{max-width:46em;margin:0 auto;padding:56px 32px 80px;}',
    '</style></head><body><article class="mdadocument">',
    body,
    '</article></body></html>'
  ].join('\n')
}
