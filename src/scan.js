/**
 * 纯函数层：mda 文档扫描（大纲 / 标签 / 统计）与文档结构工具。
 *
 * 与 packages/dsh-mda-editor 的 mda-syntax.js 用同一套跳过规则（代码块、公式区间、
 * 前置信息里的 `@eq:x` 既不算标签也不算引用），这样侧栏数字和正文对得上。
 */

const CITE = /\[@[A-Za-z0-9_:.-]+\]/g

function classify(text) {
  const t = text.trim()
  if (t === '+++') return 'frontmatter-delimiter'
  if (/^:::/.test(t)) return 'fence'
  if (/^(```|~~~)/.test(t)) return 'code-fence'
  return 'text'
}

function mathRangesOf(text) {
  const ranges = []
  let i = 0
  while (i < text.length) {
    if (text[i] !== '$') { i++; continue }
    if (text[i + 1] === '$') {
      const end = text.indexOf('$$', i + 2)
      if (end !== -1) { ranges.push([i, end + 2]); i = end + 2; continue }
    }
    const end = text.indexOf('$', i + 1)
    if (end === -1) break
    ranges.push([i, end + 1])
    i = end + 1
  }
  return ranges
}

const stripInlineMath = (text) => {
  const ranges = mathRangesOf(text)
  if (!ranges.length) return text
  let out = ''
  let cursor = 0
  for (const [from, to] of ranges) {
    out += text.slice(cursor, from) + ' '.repeat(to - from)
    cursor = to
  }
  return out + text.slice(cursor)
}

/**
 * 扫描全文，一次得到标题、标签、引用与统计。
 *
 * 跳过规则（也是"着色的地方才有数字"的保证）：
 *   代码围栏内、`+++` 前置信息内、多行公式的**内部**行都不参与识别。
 * 但两类"看起来像围栏"的行必须收标签，否则左栏会漏：
 *   `:::thm {#thm:x}`  —— 环境开围栏行本身带标签
 *   `$$ {#eq:x}`       —— 多行公式的**收尾**行才是标签所在行
 * 早期版本在这两处提前 return，导致 thm/def 标签与多数 eq 标签都不显示，
 * 还让 `@thm:x` 被误判成悬空引用。
 */
export function analyseDocument(src) {
  const lines = String(src).replace(/^\uFEFF/, '').split(/\r?\n/)
  const headings = []
  const labels = []
  const refs = []
  const seen = new Set()
  let cites = 0
  let equations = 0

  const addLabels = (text, lineNo) => {
    const re = /\{#([^}\s]+)\}/g
    let m
    while ((m = re.exec(text))) {
      if (seen.has(m[1])) continue
      seen.add(m[1])
      labels.push({ label: m[1], line: lineNo })
    }
  }

  let inFence = false      // ``` 代码围栏
  let inFront = false      // +++ 前置信息
  let inBlockMath = false  // 多行 $$ 块内部

  lines.forEach((raw, i) => {
    const kind = classify(raw)

    if (kind === 'code-fence') { inFence = !inFence; return }
    if (kind === 'frontmatter-delimiter') { inFront = !inFront; return }
    if (inFence || inFront) return

    if (inBlockMath) {
      // 只有收尾行可能带标签；中间行整段跳过
      if (/^\s*\$\$/.test(raw)) {
        inBlockMath = false
        addLabels(raw, i + 1)
      }
      return
    }

    if (/^\s*\$\$/.test(raw)) {
      equations += 1
      addLabels(raw, i + 1)                       // 单行 `$$…$$ {#eq:x}` 的标签也在这
      const rest = raw.trim().slice(2)
      if (rest.indexOf('$$') === -1) inBlockMath = true
      return
    }

    if (kind === 'fence') {
      addLabels(raw, i + 1)                       // :::thm {#thm:x}
      return
    }

    if (raw.trim() === '') return

    const h = /^(#{1,6})\s+(.+?)\s*$/.exec(raw)
    if (h) {
      const lm = /\{#([^}]*)\}/.exec(h[2])
      headings.push({
        level: h[1].length,
        text: h[2].replace(/\s*\{#[^}]*\}\s*$/, '').trim(),
        label: lm ? lm[1] : '',
        line: i + 1
      })
    }

    addLabels(raw, i + 1)

    // 行内公式里的 `@x:y` 不算引用（与编辑器的着色谱一致）
    const forRefs = stripInlineMath(raw)
    const rm = /@([A-Za-z][A-Za-z0-9]*):([^\s，。、；：（）()[\]{}'"*]+)/g
    let x
    while ((x = rm.exec(forRefs))) refs.push(x[1] + ':' + x[2])
    cites += (raw.match(CITE) || []).length
  })

  const known = new Set(labels.map((l) => l.label))
  const unresolved = refs.filter((r) => !known.has(r)).length

  return {
    headings,
    labels,
    refs,
    unresolved,
    stats: { headings: headings.length, labels: labels.length, equations, citations: cites }
  }
}

/** 只关心大纲与统计时的便捷入口。 */
export function scanDocument(src) {
  const { headings, labels, stats, unresolved } = analyseDocument(src)
  return { headings, labels, stats, unresolved }
}

/** 引用点了但文档里没有同名标签的个数（渲染后会显示 ??）。 */
export function countUnresolved(src) {
  return analyseDocument(src).unresolved
}

/** 中英文混排字数（CJK 按字、拉丁按词）。 */
export function countWords(s) {
  const str = String(s)
  const cjk = (str.match(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/g) || []).length
  const latin = (str.replace(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/g, ' ').match(/[A-Za-z0-9_'-]+/g) || []).length
  return cjk + latin
}

/** 解析 `+++` TOML 前置信息（够用即可：title / subtitle / authors / date / bibliography）。 */
export function parseFrontMatter(src) {
  const out = { title: '', subtitle: '', authors: [], date: '', bibPath: null }
  const m = /^\+{3}\r?\n([\s\S]*?)\r?\n\+{3}/.exec(String(src).replace(/^\uFEFF/, ''))
  if (!m) return out
  const fm = m[1]
  const get = (k) => {
    const mm = new RegExp('^\\s*' + k + '\\s*=\\s*"([^"]*)"', 'm').exec(fm)
    return mm ? mm[1] : ''
  }
  out.title = get('title')
  out.subtitle = get('subtitle')
  out.date = get('date')
  const au = /^\s*authors\s*=\s*\[([^\]]*)\]/m.exec(fm)
  if (au) out.authors = (au[1].match(/"([^"]*)"/g) || []).map((s) => s.replace(/"/g, ''))
  const block = /\[bibliography\]([\s\S]*?)(?=\r?\n\[|$)/.exec(fm)
  if (block) {
    const p = /path\s*=\s*"([^"]+)"/.exec(block[1])
    if (p) out.bibPath = p[1]
  }
  return out
}

/** 去掉会让 WASM 版报错的 `[bibliography] path=` 字段（WASM 无文件系统），并统一换行符。 */
export function prepareSource(src) {
  let s = String(src).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  s = s.replace(/\[bibliography\][\s\S]*?(?=\n\+{3}|\n\[|$)/, '')
  s = s.replace(/^\s*bibliography\s*=\s*"[^"]*"\s*$/m, '')
  return s
}
