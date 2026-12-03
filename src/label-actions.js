/**
 * 标签快捷输入的纯逻辑：判断一行是标题 / `:::` 环境 / 公式，并算出让 CM6 直接
 * 应用的插入方案。不碰 DOM、不碰 EditorState，方便单测。
 *
 * 依据实测的笔记形态（49 篇、886 处引用）：
 *   # 图与术语 {#sec:图与术语}
 *   :::thm {#thm:握手定理}
 *   $$ {#eq:Tutte条件}        ← 标签挂在收尾的 $$ 行
 */

/** 环境类型 → 标签前缀 */
export const ENV_PREFIX = {
  thm: 'thm', theorem: 'thm',
  def: 'def', definition: 'def',
  cor: 'cor', corollary: 'cor',
  prop: 'prop', proposition: 'prop',
  lem: 'lem', lemma: 'lem',
  ex: 'ex', example: 'ex',
  algo: 'algo', algorithm: 'algo',
  fig: 'fig', figure: 'fig'
}

/** 前缀 → 补全列表里用的符号 */
export const PREFIX_SIGIL = {
  sec: '§', eq: '式', thm: '定理', def: '定义', cor: '推论', prop: '命题',
  lem: '引理', ex: '例', fig: '图', tab: '表', algo: '算法'
}

/** 补全里可选的标签前缀（顺序即展示顺序） */
export const LABEL_PREFIXES = ['sec', 'eq', 'thm', 'def', 'cor', 'prop', 'lem', 'ex', 'fig', 'tab', 'algo']

/** 前缀 → 中文类别名（左栏分组标题用） */
export const PREFIX_NAME = {
  sec: '章节', eq: '公式', thm: '定理', def: '定义', cor: '推论', prop: '命题',
  lem: '引理', ex: '例', fig: '图', tab: '表', algo: '算法'
}

/** 左栏分组的固定顺序（章节与公式在前，因为用得最多） */
export const PREFIX_ORDER = ['sec', 'eq', 'thm', 'def', 'cor', 'prop', 'lem', 'ex', 'fig', 'tab', 'algo']

const CJK = /[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/
const CJK_PUNCT = /[，。、；：！？（）【】《》“”‘’·—…]/g

/**
 * 由标题文字推出标签正文的默认值。
 *
 * 用户自己的写法是「能省则省」：`Dijkstra 算法` → `Dijkstra算法`、
 * `图的图示` → `图示`。后一种省法无法机器推断，所以这里只做无争议的清洗：
 * 去掉行内公式、强调标记、CJK 标点，以及紧贴 CJK 的空格。
 */
export function labelPrefill(text) {
  let s = String(text || '')
  s = s.replace(/\$[^$]*\$/g, '')          // 行内公式整段去掉（标签里放 $ 会很难看）
  s = s.replace(/[*_`~]/g, '')             // 强调 / 代码标记
  s = s.replace(CJK_PUNCT, '')             // 中文标点
  s = s.replace(/\s+/g, ' ').trim()
  // 紧贴中日韩字符的空格去掉：`Dijkstra 算法` → `Dijkstra算法`
  s = s.replace(new RegExp('(' + CJK.source + ')\\s+', 'g'), '$1')
  s = s.replace(new RegExp('\\s+(' + CJK.source + ')', 'g'), '$1')
  return s
}

/**
 * 分析单行。
 * @param {string} text 行文本
 * @returns {null | {kind: 'heading'|'env'|'equation', prefix: string, prefill: string, labelBody: [number, number]|null}}
 *   labelBody 是已有标签**正文**在行内的区间；存在时调用方应把光标放进去而不是再插一个。
 */
export function detectBlock(text) {
  const line = String(text)

  // 标题：`# 标题 {#sec:x}`
  const h = /^(#{1,6})\s+(.*?)\s*$/.exec(line)
  if (h) {
    const body = h[2]
    const m = /\{#([^}\s]*)\}/.exec(body)
    const labelBody = m
      ? [h[1].length + 1 + m.index + 2, h[1].length + 1 + m.index + 2 + m[1].length]
      : null
    return {
      kind: 'heading',
      prefix: 'sec',
      prefill: labelPrefill(body.replace(/\s*\{#[^}]*\}\s*$/, '').trim()),
      labelBody
    }
  }

  // 环境围栏：`:::thm {#thm:x}` / `:::thm` / `:::`（关闭行不处理）
  const env = /^:::\s*([A-Za-z]+)\b(.*)$/.exec(line)
  if (env) {
    const type = env[1].toLowerCase()
    const m = /\{#([^}\s]*)\}/.exec(line)
    return {
      kind: 'env',
      prefix: ENV_PREFIX[type] || 'thm',
      prefill: '',
      labelBody: m ? [m.index + 2, m.index + 2 + m[1].length] : null
    }
  }

  // 公式：单行 `$$…$$`，或多行块的收尾 `$$`
  const t = line.trim()
  if (t.startsWith('$$')) {
    const m = /\{#([^}\s]*)\}/.exec(line)
    return {
      kind: 'equation',
      prefix: 'eq',
      prefill: '',
      labelBody: m ? [m.index + 2, m.index + 2 + m[1].length] : null
    }
  }

  return null
}

/**
 * 从 `$$` 开始找这个公式块的收尾行（0-based）。
 * 单行 `$$…$$` 返回自身；找不到返回 null。
 */
export function findEquationCloseLine(lines, startIndex) {
  const first = String(lines[startIndex] || '')
  const trimmed = first.trim()
  if (!trimmed.startsWith('$$')) return null
  // 这一行里还有第二个 $$ → 单行块
  if (first.indexOf('$$', first.indexOf('$$') + 2) !== -1) return startIndex
  for (let i = startIndex + 1; i < lines.length; i++) {
    if (String(lines[i]).trim().startsWith('$$')) return i
  }
  return null
}

/**
 * 计算「追加标签」这一笔编辑。
 *
 * 选区只覆盖**预填的名字**，不含 `{#sec:` 前缀 —— 否则一打字就把前缀也覆盖掉。
 * 名字为空（公式）时选区坍缩成光标，正好落在 `{#eq:` 后面。
 *
 * @param {string} lineText 目标行文本
 * @param {{prefix: string, prefill: string}} block detectBlock 的结果
 * @returns {{insertAt: number, insert: string, selStart: number, selEnd: number}} 行内偏移
 */
export function planLabelInsertion(lineText, block) {
  const text = String(lineText)
  const insertAt = text.replace(/\s+$/, '').length
  const needsSpace = insertAt > 0
  const insert = (needsSpace ? ' ' : '') + '{#' + block.prefix + ':' + block.prefill + '}'
  const bodyStart = insertAt + (needsSpace ? 1 : 0) + 2 + block.prefix.length + 1
  const selStart = bodyStart
  const selEnd = bodyStart + block.prefill.length
  return { insertAt, insert, selStart, selEnd }
}

/** 把行内偏移转成文档偏移的选区对象。 */
export function selectionFor(lineFrom, plan) {
  return { anchor: lineFrom + plan.selStart, head: lineFrom + plan.selEnd }
}
