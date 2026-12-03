/**
 * 文档扫描测试。重点回归两个漏标签的老 bug：
 *  - `:::thm {#thm:x}` 的标签（开围栏行曾被当成围栏直接跳过）
 *  - 多行公式收尾行 `$$ {#eq:x}`（曾被 inBlockMath 提前 return 掉）
 * 这两处漏收还会让 `@thm:x` 被误判成"悬空"。
 *
 *   node --test test/scan.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const scan = await import(pathToFileURL(path.join(ROOT, 'src', 'scan.js')).href)

const DOC = `+++
title = "样例"
keywords = ["\\#sec:在属性里"]
+++

# 图与术语 {#sec:术语}

:::thm {#thm:握手定理}
定理内容，见 @eq:握手。
:::

:::cor {#cor:奇度}
推论内容。
:::

多行公式：

$$
\\sum_{v \\in V} d(v) = 2|E|
$$ {#eq:握手}

单行公式 $$a^2+b^2$$ {#eq:小} 与行内 $x$。

\`\`\`
:::thm {#thm:代码里的}
# 代码里的标题 {#sec:假的}
\`\`\`

见 @thm:握手定理 与 @cor:奇度 与 @sec:术语。
`

test('环境开围栏行的标签会被收进来', () => {
  const r = scan.scanDocument(DOC)
  const labels = r.labels.map((l) => l.label)
  assert.ok(labels.includes('thm:握手定理'), ':::thm 的标签不能漏')
  assert.ok(labels.includes('cor:奇度'))
})

test('多行公式收尾行的标签会被收进来', () => {
  const labels = scan.scanDocument(DOC).labels.map((l) => l.label)
  assert.ok(labels.includes('eq:握手'), '$$ {#eq:...} 收尾行的标签不能漏')
  assert.ok(labels.includes('eq:小'), '单行公式的标签也要在')
})

test('代码块与前置信息里的同名结构不算标签', () => {
  const labels = scan.scanDocument(DOC).labels.map((l) => l.label)
  assert.ok(!labels.includes('thm:代码里的'))
  assert.ok(!labels.includes('sec:假的'))
  assert.ok(!labels.includes('sec:在属性里'))
})

test('引用计数不再把 thm/cor 误判成悬空', () => {
  const r = scan.scanDocument(DOC)
  assert.equal(r.unresolved, 0, 'thm/cor/sec 三个引用都能在本文件里找到标签')
  assert.equal(scan.countUnresolved(DOC), 0)
  assert.equal(scan.countUnresolved('见 @eq:不存在'), 1)
})

test('公式块内部的 @ 与 $…$ 里的 @ 不算引用', () => {
  const r = scan.analyseDocument('文本 $a @x:y$ 结束\n\n$$\n@eq:内部\n$$\n')
  assert.equal(r.refs.length, 0, '行内公式与公式块内部都不应产生引用')
})

test('标题解析：去掉尾部标签，取到层级与标签名', () => {
  const r = scan.scanDocument(DOC)
  const h = r.headings.find((x) => x.text === '图与术语')
  assert.ok(h)
  assert.equal(h.level, 1)
  assert.equal(h.label, 'sec:术语')
  assert.equal(r.headings.length, 1, '代码块里的 # 标题不算')
})

test('统计：公式数按"块"计，不按 $$ 出现次数计', () => {
  const r = scan.scanDocument('$$\na\n$$\n\n$$\nb\n$$\n\n$$c$$\n')
  assert.equal(r.stats.equations, 3)
})
