/**
 * 标签快捷输入的纯逻辑测试。
 *   node --test test/label-actions.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const la = await import(pathToFileURL(path.join(ROOT, 'src', 'label-actions.js')).href)

test('预填文字：去掉行内公式、强调与紧贴中文的空格', () => {
  assert.equal(la.labelPrefill('Dijkstra 算法'), 'Dijkstra算法')
  assert.equal(la.labelPrefill('图的图示'), '图的图示')
  assert.equal(la.labelPrefill('**匹配** 与覆盖'), '匹配与覆盖')
  assert.equal(la.labelPrefill('设 $G$ 为图'), '设为图')
  assert.equal(la.labelPrefill('并、联与对称差'), '并联与对称差')
})

test('识别标题行，并给出标签正文的区间', () => {
  const withLabel = la.detectBlock('# 图与术语 {#sec:图与术语}')
  assert.equal(withLabel.kind, 'heading')
  assert.equal(withLabel.prefix, 'sec')
  assert.equal(withLabel.prefill, '图与术语')
  const [s, e] = withLabel.labelBody
  assert.equal('# 图与术语 {#sec:图与术语}'.slice(s, e), 'sec:图与术语')

  const bare = la.detectBlock('## 匹配理论')
  assert.equal(bare.kind, 'heading')
  assert.equal(bare.prefill, '匹配理论')
  assert.equal(bare.labelBody, null)

  assert.equal(la.detectBlock('正文里出现 # 号'), null)
})

test('识别 ::: 环境并按类型给前缀', () => {
  const cor = la.detectBlock(':::cor {#cor:边极大图}')
  assert.equal(cor.kind, 'env')
  assert.equal(cor.prefix, 'cor')
  assert.equal(':::cor {#cor:边极大图}'.slice(...cor.labelBody), 'cor:边极大图')

  assert.equal(la.detectBlock(':::thm').prefix, 'thm')
  assert.equal(la.detectBlock(':::figure {#fig:x}').prefix, 'fig')
  assert.equal(la.detectBlock(':::algorithm').prefix, 'algo')
  assert.equal(la.detectBlock(':::'), null, '裸 ::: 是关闭行，不是开环境')
})

test('识别公式行，标签落在收尾的 $$ 行', () => {
  assert.equal(la.detectBlock('$$').prefix, 'eq')
  const closed = la.detectBlock('$$ {#eq:Tutte条件}')
  assert.equal('$$ {#eq:Tutte条件}'.slice(...closed.labelBody), 'eq:Tutte条件')

  const lines = ['前文', '$$', 'o(G-S)\\le|S|,', '$$', '后文']
  assert.equal(la.findEquationCloseLine(lines, 1), 3, '多行块应定位到收尾 $$')
  assert.equal(la.findEquationCloseLine(['$$a+b$$'], 0), 0, '单行块收尾是自己')
  assert.equal(la.findEquationCloseLine(['$$', 'no close'], 0), null)
})

test('插入方案：追加标签并选中标签正文', () => {
  const line = '# 图的图示'
  const plan = la.planLabelInsertion(line, { prefix: 'sec', prefill: '图示' })
  assert.equal(plan.insert, ' {#sec:图示}')
  const applied = line + plan.insert
  assert.equal(applied, '# 图的图示 {#sec:图示}')
  assert.equal(applied.slice(plan.selStart, plan.selEnd), '图示', '只选中预填的名字，前缀保留')
  assert.equal(applied.slice(plan.selStart - 6, plan.selStart), '{#sec:', '选区起点紧接在 {#sec: 之后')

  const eqPlan = la.planLabelInsertion('$$', { prefix: 'eq', prefill: '' })
  assert.equal('$$' + eqPlan.insert, '$$ {#eq:}')
  assert.equal(eqPlan.selStart, eqPlan.selEnd, '公式没有预填文字，光标落在标签里')

  const sel = la.selectionFor(100, plan)
  assert.equal(sel.anchor, 100 + plan.selStart)
  assert.equal(sel.head, 100 + plan.selEnd)
})

test('环境片段模板能被 CM6 snippet 正确解析', async () => {
  const cm = await import(pathToFileURL(path.join(ROOT, 'src', 'completion.js')).href)
  const options = cm.envOptions()
  assert.equal(options.length, 8)
  const labels = options.map((o) => o.label)
  assert.ok(labels.includes(':::thm'))
  assert.ok(labels.includes(':::figure'))
  // snippetCompletion 在构造时就会解析模板，模板写错这里会直接抛
  assert.equal(typeof cm.mdaCompletions({ getRefItems: () => [] }), 'object')
  assert.equal(typeof cm.envDepthAt, 'function')
})

test('@ 补全项：标签名做 label，编号做 detail', () => {
  return (async () => {
    const cm = await import(pathToFileURL(path.join(ROOT, 'src', 'completion.js')).href)
      .catch(() => null)
    if (!cm) return // 该模块依赖 @codemirror/autocomplete，没装就跳过
    const scan = { labels: [{ label: 'sec:图与术语', line: 3 }, { label: 'eq:Tutte条件', line: 7 }, { label: 'sec:图与术语', line: 9 }] }
    const items = cm.refItemsFromScan(scan, (ref) => (ref.startsWith('sec:') ? '3' : '(12)'))
    assert.equal(items.length, 2, '重复标签只出现一次')
    assert.equal(items[0].label, '图与术语')
    assert.equal(items[0].apply, '@sec:图与术语')
    assert.equal(items[0].detail, '§ 3')
    assert.equal(items[1].detail, '式 (12)')
  })()
})
