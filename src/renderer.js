/**
 * 渲染管线：markdown-academic WASM → HTML → 后处理 → KaTeX。
 *
 * 后处理不是装饰，是必需的补丁层（实测 0.1.0）：
 *  - WASM 未编译 math 特性（hasFeature('katex') === false），公式只是 `\(…\)` / `\[…\]`
 *    文本，必须由 KaTeX 再过一遍；
 *  - `::: env` 体内的 `$$…$$ {#eq:x}` 链接 href 正确、文字却回落成 `??eq:x`，
 *    需要按锚点回填（repairUnresolvedRefs）；
 *  - 英文的 "Section 3" / "Theorem 1" 要按正文语种本地化；
 *  - `[@key]` 的编号与文献表由前端按 .bib 生成（WASM 读不了文件）。
 */
import initMda, { renderMarkdown, RenderOptions } from 'markdown-academic/pkg'
import katex from 'katex'
import { formatBibEntry } from './bib.js'
import { prepareSource } from './scan.js'
import { normalizeLabelId, buildIdIndex } from './preview-ux.js'
import { cleanDocument } from './document-html.js'

let wasmReady = null

/**
 * Lazily initialize from explicit WASM bytes without fetching.
 * @param {{loadBytes: () => Promise<Uint8Array|ArrayBuffer>}} opts
 */
export function ensureWasm(opts) {
  if (!wasmReady) {
    wasmReady = (async () => {
      const bytes = await opts.loadBytes()
      try {
        await initMda({ module_or_path: bytes })
      } catch (e) {
        // 老版 wasm-bindgen 只接受裸参数（会打 deprecation 警告，但能用）
        await initMda(bytes)
      }
    })().catch((e) => { wasmReady = null; throw e })
  }
  return wasmReady
}

export function renderToHtml(src, backend = 'katex') {
  // renderMarkdown 接管 RenderOptions 的所有权，之后不要再 free()
  const o = new RenderOptions()
  o.setMathBackend(backend)
  return renderMarkdown(prepareSource(src), o)
}

/* ---------------- 后处理 ---------------- */

function repairUnresolvedRefs(root, idIndex) {
  root.querySelectorAll('a.mdaref').forEach((a) => {
    const text = a.textContent.trim()
    const href = a.getAttribute('href') || ''
    if (!href.startsWith('#')) return
    let id = href.slice(1)
    try { id = decodeURIComponent(id) } catch (e) { /* 保留原样 */ }
    // 渲染器保留标签大小写，而引用可能写成另一种大小写；按归一化 id 查
    const target = idIndex.get(normalizeLabelId(id))
    if (!target) return
    if (target.id !== id) a.setAttribute('href', '#' + encodeURIComponent(target.id))
    if (!text.startsWith('??')) return

    const eqnum = target.querySelector('.mdaequation-number')
    if (target.classList.contains('mdaequation') && eqnum) {
      a.textContent = 'Equation ' + eqnum.textContent.trim()
      return
    }
    const head = target.querySelector('.mdaenv-header')
    if (head) {
      const m = /^([A-Za-z]+)\s+(\d+)/.exec(head.textContent.trim())
      if (m) a.textContent = m[1] + ' ' + m[2]
      return
    }
    const cap = target.querySelector('caption strong, figcaption strong')
    if (cap) {
      const m = /^(Table|Figure)\s+(\d+)/.exec(cap.textContent.trim())
      if (m) a.textContent = m[1] + ' ' + m[2]
      return
    }
    const secnum = target.querySelector('.mdasection-number')
    if (secnum) a.textContent = 'Section ' + secnum.textContent.trim()
  })
}

const REF_LOCALE = [
  [/^Section (\d+(?:\.\d+)*)$/, '第 $1 节'],
  [/^Appendix ([A-Z0-9]+)$/, '附录 $1'],
  [/^Theorem (\d+)$/, '定理 $1'],
  [/^Lemma (\d+)$/, '引理 $1'],
  [/^Proposition (\d+)$/, '命题 $1'],
  [/^Corollary (\d+)$/, '推论 $1'],
  [/^Definition (\d+)$/, '定义 $1'],
  [/^Example (\d+)$/, '例 $1'],
  [/^Remark (\d+)$/, '注 $1'],
  [/^Figure (\d+)$/, '图 $1'],
  [/^Table (\d+)$/, '表 $1'],
  [/^Algorithm (\d+)$/, '算法 $1'],
  [/^Equation \((\d+)\)$/, '式 ($1)'],
  [/^\((\d+)\)$/, '式 ($1)']
]

function localizeReferences(root) {
  root.querySelectorAll('a.mdaref').forEach((a) => {
    const text = a.textContent.trim()
    for (const [re, rep] of REF_LOCALE) {
      if (re.test(text)) { a.textContent = text.replace(re, rep); return }
    }
  })
}

const ENV_LOCALE = {
  Theorem: '定理', Lemma: '引理', Proposition: '命题', Corollary: '推论',
  Definition: '定义', Example: '例', Remark: '注', Algorithm: '算法',
  Proof: '证明', Note: '注记', Abstract: '摘要', Warning: '警告',
  Figure: '图', Table: '表'
}

function localizeEnvHeaders(root) {
  root.querySelectorAll('.mdaenv-header').forEach((h) => {
    const tag = h.querySelector('strong, em')
    const holder = tag || h
    const raw = holder.textContent.trim()
    const word = raw.replace(/[.。]\s*$/, '')
    if (ENV_LOCALE[word]) holder.textContent = ENV_LOCALE[word] + (raw !== word && tag && tag.tagName === 'EM' ? '。' : '')
  })
  root.querySelectorAll('figcaption').forEach((c) => {
    const strong = c.querySelector('strong')
    const m = strong && /^Figure\s+(\d+)\s*:?$/.exec(strong.textContent.trim())
    if (m) strong.textContent = '图 ' + m[1] + '：'
  })
  root.querySelectorAll('caption').forEach((c) => {
    const t = c.textContent
    const m = /^Table\s+(\d+):\s*/.exec(t)
    if (m) c.textContent = '表 ' + m[1] + '：' + t.slice(m[0].length)
  })
}

/**
 * 引用编号 + 文献表 + 中文化。
 * @param {DocumentFragment} root
 * @param {{bib: Map<string, object>, isZh: boolean}} opts
 */
function decorateCitations(root, opts) {
  const bib = opts.bib || new Map()
  const num = new Map()
  const order = []
  root.querySelectorAll('span.mdacitation a[href^="#bib-"]').forEach((a) => {
    let key = a.getAttribute('href').slice(5)
    try { key = decodeURIComponent(key) } catch { /* preserve malformed labels as text */ }
    if (!num.has(key)) { num.set(key, num.size + 1); order.push(key) }
    a.textContent = String(num.get(key))
    if (!bib.has(key)) {
      a.classList.add('mda-cite-missing')
      a.title = opts.missingCiteTip ? opts.missingCiteTip(key) : '未在参考文献库中找到：' + key
    } else {
      a.title = formatBibEntry(bib.get(key))
    }
  })

  repairUnresolvedRefs(root, buildIdIndex(root))
  if (opts.isZh) {
    localizeReferences(root)
    localizeEnvHeaders(root)
  }

  const listed = order.filter((k) => bib.has(k))
  if (listed.length) {
    const sec = root.ownerDocument.createElement('section')
    sec.className = 'mdabibliography'
    const heading = sec.appendChild(root.ownerDocument.createElement('h2'))
    heading.textContent = opts.isZh ? '参考文献' : 'References'
    const items = sec.appendChild(root.ownerDocument.createElement('ol'))
    listed.forEach((k) => {
      const item = items.appendChild(root.ownerDocument.createElement('li'))
      item.id = 'bib-' + k
      item.textContent = formatBibEntry(bib.get(k))
    })
    root.appendChild(sec)
  }
}

function parseHtmlFragment(html, doc) {
  const Parser = doc.defaultView?.DOMParser || DOMParser
  const parsed = new Parser().parseFromString(html, 'text/html')
  const frag = doc.createDocumentFragment()
  while (parsed.body.firstChild) frag.append(doc.adoptNode(parsed.body.firstChild))
  return frag
}

/** 用 KaTeX 渲染 `.math.inline` / `.math.display` 里的 `\(…\)` `\[…\]`。 */
function renderMath(root) {
  root.querySelectorAll('.math').forEach((el) => {
    const display = el.classList.contains('display')
    let tex = el.textContent.trim()
    tex = tex.replace(/^\\[[(]/, '').replace(/\\[\])]$/, '').trim()
    if (!tex) return
    try {
      const out = katex.renderToString(tex, {
        displayMode: display,
        throwOnError: false,
        strict: false,
        trust: false,
        errorColor: '#b91c1c'
      })
      el.replaceChildren(parseHtmlFragment(out, el.ownerDocument))
    } catch (e) {
      const error = el.ownerDocument.createElement('span')
      error.className = 'math-error'
      error.textContent = tex
      el.replaceChildren(error)
    }
  })
}

/** 超宽行间公式等比缩小，避免撑出横向滚动条。 */
function fitWideMath(root) {
  const formulas = Array.from(root.querySelectorAll('.katex-display'))
  for (const d of formulas) if (d.style.fontSize) d.style.fontSize = ''
  // Batch layout reads before making any writes.
  const scales = formulas.map((d) => {
    const width = d.clientWidth
    const content = d.scrollWidth
    return width && content > width + 2 ? Math.max(0.66, width / content) : 1
  })
  formulas.forEach((d, i) => { if (scales[i] < 1) d.style.fontSize = scales[i].toFixed(3) + 'em' })
}

/**
 * 完整渲染：源码 → 可插入 DOM 的 HTML。
 * @param {string} src
 * @param {{bib?: Map<string, object>, isZh?: boolean, resolveImage?: (src: string) => string|null}} opts
 */
export function renderTemplate(src, opts = {}) {
  const doc = opts.document || document
  const tpl = doc.createElement('template')
  tpl.content.append(parseHtmlFragment(renderToHtml(src), doc))
  cleanDocument(tpl.content, opts.resolveImage, { imageUnavailable: opts.imageUnavailable })
  decorateCitations(tpl.content, opts)
  renderMath(tpl.content)
  return tpl
}

export function renderDocument(src, opts) {
  return renderTemplate(src, opts).innerHTML
}

export function fitRenderedMath(root) {
  fitWideMath(root)
}
