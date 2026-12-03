/**
 * 渲染管线测试：在 jsdom 里跑真实的 WASM 渲染 + KaTeX + 后处理。
 *
 *   node --test test/renderer.test.mjs
 */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const require = createRequire(import.meta.url)

const SAMPLE = `+++
title = "自检样例"
authors = ["测试"]
+++

# 标题 {#sec:a}

行内公式 $x^2+y^2=z^2$ 与引用 @sec:a。

$$e^{i\\pi}+1=0$$ {#eq:e}

::: theorem {#thm:t}
定理陈述，见 @eq:e。
:::

引用文献 [@knuth1984]。
`

let renderer
let dom_window

before(async () => {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'https://localhost/' })
  dom_window = dom.window
  for (const k of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'getComputedStyle']) {
    globalThis[k] = k === 'window' ? dom.window : dom.window[k]
  }
  globalThis.CSS = dom.window.CSS || {}
  if (typeof globalThis.CSS.escape !== 'function') {
    globalThis.CSS.escape = (s) => String(s).replace(/[^a-zA-Z0-9_\u00A0-\uFFFF-]/g, (c) => '\\' + c)
  }
  renderer = await import(pathToFileURL(path.join(ROOT, 'src', 'renderer.js')).href)
  await renderer.ensureWasm({ loadBytes: () => fs.readFileSync(require.resolve('markdown-academic/pkg/markdown_academic_bg.wasm')) })
})

test('WASM 渲染出定理环境、编号公式与引用锚点', () => {
  const html = renderer.renderToHtml(SAMPLE)
  assert.match(html, /mdatheorem/, '应输出定理环境')
  assert.match(html, /mdaequation/, '应输出带编号公式')
  assert.match(html, /mdaref/, '应输出交叉引用')
  assert.match(html, /<span class="mdasection-number">1<\/span>/, '标题应带章节号')
})

test('完整渲染：KaTeX 生效、中文环境头、?? 被回填', async () => {
  const html = renderer.renderDocument(SAMPLE, { bib: new Map(), isZh: true })
  assert.match(html, /class="katex"/, '公式应被 KaTeX 渲染')
  assert.ok(!html.includes('\\(x^2'), '不应残留未渲染的公式定界符')
  assert.match(html, /定理/, '定理环境头应中文化')
  assert.ok(!html.includes('??'), '不应残留 ?? 引用')
  assert.match(html, /第 1 节/, '章节引用应中文化')
  assert.match(html, /式 \(1\)/, '公式引用应中文化')
})

test('文献引用编号 + 自动参考文献表', async () => {
  const bib = new Map([['knuth1984', { author: 'Knuth, Donald E.', title: 'The TeXbook', publisher: 'Addison-Wesley', year: '1984' }]])
  const html = renderer.renderDocument(SAMPLE, { bib, isZh: true })
  assert.match(html, /mdabibliography/, '应生成参考文献表')
  assert.match(html, /Knuth, D\. E\./, '作者名应缩写')
  assert.match(html, /参考文献/, '文献表标题应中文化')
})

/**
 * 回归：渲染器保留标签大小写（`{#Lem:x}` → `id="Lem-x"`），
 * 引用却可能写成 `@lem:x`。回填 `??` 时必须按归一化 id 查，否则一直是 ??。
 */
test('引用大小写与标签不一致时也能回填编号', async () => {
  const src = '::: Lem {#Lem:Alon-Chung}\n正文\n:::\n\n见 @lem:Alon-Chung。\n'
  const html = renderer.renderDocument(src, { bib: new Map(), isZh: true })
  assert.ok(!html.includes('??'), '大小写不同不应留下 ??')
  assert.match(html, /引理\s*1/, '应回填成“引理 1”')
})

test('悬空引用标红而不是静默丢弃', async () => {
  const html = renderer.renderDocument('[@nope2020]', { bib: new Map(), isZh: false })
  assert.match(html, /mda-cite-missing/, '缺失文献应有标记类')
})

test('CRLF 换行符（Windows 常见）与 bibliography 前置信息都能正常渲染', async () => {
  const crlf = SAMPLE.replace('+++\n', '+++\n[bibliography]\npath = "refs.bib"\n').replace(/\r?\n/g, '\r\n')
  const html = renderer.renderDocument(crlf, { bib: new Map(), isZh: true })
  assert.match(html, /mdatheorem/, 'CRLF 文档应正常渲染定理环境')
  assert.ok(!html.includes('??'), 'CRLF 文档交叉引用不应残留 ??')
})

/**
 * 回归：用户在 Obsidian 里看到"公式重复两遍"。
 * 原因是 KaTeX 的 htmlAndMathml 输出两份，而 Obsidian 只带 MathJax、没有
 * `.katex-mathml` 的裁切规则。这里确认样式表确实把那一条盖住了。
 */
test('KaTeX 双份输出里 MathML 那份被样式裁掉', async () => {
  const css = fs.readFileSync(path.join(ROOT, 'dist', 'styles.css'), 'utf8')

  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)

  const host = document.createElement('div')
  host.className = 'mda-root'
  document.body.appendChild(host)
  host.innerHTML = renderer.renderDocument(SAMPLE, { bib: new Map(), isZh: true })

  const mml = host.querySelector('.katex-mathml')
  const html = host.querySelector('.katex-html')
  assert.ok(mml, 'KaTeX 应输出 MathML 分支')
  assert.ok(html, 'KaTeX 应输出 HTML 分支')

  const cs = dom_window.getComputedStyle(mml)
  assert.equal(cs.position, 'absolute', 'MathML 分支应被绝对定位')
  assert.equal(cs.width, '1px', 'MathML 分支应被裁成 1px')
  assert.equal(cs.overflow, 'hidden', 'MathML 分支应隐藏溢出')

  style.remove()
  host.remove()
})
