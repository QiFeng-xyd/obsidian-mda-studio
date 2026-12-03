/**
 * 三处补全（都用 @codemirror/autocomplete）：
 *
 *   `@`    → 文档里的标签（带 §3 / 式(12) / 定理 5 这样的编号提示）
 *   `:::`  → 环境片段（:::thm {#thm:} … :::），光标落在标签里
 *   `{#`   → 标签前缀（sec: / eq: / thm: …）
 *
 * `override` 会屏蔽默认的词补全，所以这里要自己覆盖全部来源，不然打字时会冒出
 * 一堆正文里的单词。
 */
import { autocompletion, snippetCompletion } from '@codemirror/autocomplete'
import { ENV_PREFIX, PREFIX_SIGIL, LABEL_PREFIXES } from './label-actions.js'

const REF_RE = /@[\w:.\-\u4e00-\u9fff]*$/
const PREFIX_RE = /\{#[A-Za-z]*$/
const ENV_RE = /:::[A-Za-z]*$/

/** 环境片段：`:::thm {#thm:}` + 空行 + 关闭行，光标停在标签正文 */
const ENV_TEMPLATES = [
  ['thm', 'thm', '定理', 'Theorem'],
  ['def', 'def', '定义', 'Definition'],
  ['cor', 'cor', '推论', 'Corollary'],
  ['prop', 'prop', '命题', 'Proposition'],
  ['lem', 'lem', '引理', 'Lemma'],
  ['ex', 'ex', '例', 'Example'],
  ['algo', 'algo', '算法', 'Algorithm'],
  ['figure', 'fig', '图', 'Figure']
]

function envOptions(locale = 'zh') {
  return ENV_TEMPLATES.map(([type, prefix, zh, en]) =>
    snippetCompletion(':::' + type + ' {#' + prefix + ':${}}\n\n:::', {
      label: ':::' + type,
      detail: locale === 'en' ? en : zh,
      type: 'keyword'
    })
  )
}

export { envOptions }

/**
 * doc 到 pos 处的 `:::` 嵌套深度（0 表示在环境外）。
 * 用来避免"正在写关闭行"时又弹片段。
 */
export function envDepthAt(doc, pos) {
  const lineNo = doc.lineAt(pos).number
  let depth = 0
  for (let i = 1; i <= lineNo; i++) {
    const t = doc.line(i).text.trim()
    if (/^:::[A-Za-z]/.test(t)) depth += 1
    else if (/^:::\s*$/.test(t) && i < lineNo) depth = Math.max(0, depth - 1)
  }
  return depth
}

/**
 * 由扫描结果生成 `@` 的补全项。
 * @param {{labels: {label: string, line: number}[]}} scan
 * @param {(label: string) => string} [numberFor] 取显示用编号（§3 / (12) / 5）
 */
export function refItemsFromScan(scan, numberFor) {
  const items = []
  const seen = new Set()
  for (const entry of (scan && scan.labels) || []) {
    const ref = entry.label
    if (seen.has(ref)) continue
    seen.add(ref)
    const i = ref.indexOf(':')
    const kind = i >= 0 ? ref.slice(0, i) : ''
    const name = i >= 0 ? ref.slice(i + 1) : ref
    const num = numberFor ? numberFor(ref) : ''
    const sigil = PREFIX_SIGIL[kind] || ''
    items.push({
      label: name,
      detail: [sigil, num].filter(Boolean).join(' '),
      apply: '@' + ref,
      type: 'text'
    })
  }
  return items
}

/**
 * @param {{getRefItems: () => any[]}} opts
 */
export function mdaCompletions(opts) {
  const getRefItems = (opts && opts.getRefItems) || (() => [])
  const getLocale = (opts && opts.getLocale) || (() => 'zh')

  const refSource = (ctx) => {
    const m = ctx.matchBefore(REF_RE)
    if (!m) return null
    // 只输了一个 `@` 也弹——这正是最常用的场景
    const items = getRefItems()
    if (!items.length) return null
    return { from: m.from, options: items, validFor: REF_RE }
  }

  const envSource = (ctx) => {
    const m = ctx.matchBefore(ENV_RE)
    if (!m) return null
    const line = ctx.state.doc.lineAt(ctx.pos)
    const before = ctx.state.sliceDoc(line.from, ctx.pos)
    if (!/^:::[A-Za-z]*$/.test(before)) return null
    // 在环境内部写 `:::` 通常是关闭行，别弹
    if (!ctx.explicit && envDepthAt(ctx.state.doc, ctx.pos) > 0) return null
    return { from: m.from, options: envOptions(getLocale()), validFor: /^:::[A-Za-z]*$/ }
  }

  const prefixSource = (ctx) => {
    const m = ctx.matchBefore(PREFIX_RE)
    if (!m) return null
    const options = LABEL_PREFIXES.map((p) => ({
      label: p + ':',
      detail: PREFIX_SIGIL[p] || '',
      apply: p + ':',
      type: 'text'
    }))
    return { from: m.from + 2, options, validFor: /^[A-Za-z]*$/ }
  }

  return autocompletion({
    override: [refSource, envSource, prefixSource],
    activateOnTyping: true,
    icons: false,
    optionClass: () => 'mda-completion-option',
    maxRenderedOptions: 60
  })
}

export { ENV_PREFIX }
