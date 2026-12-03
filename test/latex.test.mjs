/**
 * LaTeX 转换 + 真实编译测试。
 *
 * 源文件是 ESM 且依赖 `require('fs')`，所以先用 esbuild 打成 CJS 再 require，
 * 这样和插件产物走同一条加载路径。
 *
 *   node --test test/latex.test.mjs
 */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Module, { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const require_ = createRequire(path.join(ROOT, 'noop.cjs'))

const ARTICLE = `+++
title = "图的基本概念"
authors = ["课程组"]
date = "2026-11-21"
[macros]
R = "\\\\mathbb{R}"
+++

# 图与术语 {#sec:术语}

设 $\\upsilon$ 记阶，$x \\in \\R$。

$$E = mc^2$$ {#eq:e}

::: theorem {#thm:t}
定理陈述，由 @eq:e 可得。
:::

::: cor {#cor:c}
推论陈述，由 @thm:t 推出。
:::

::: prop {#prop:p}
命题陈述。
:::

| A | B |
|---|---|
| 1 | 2 |
`

let lib

before(async () => {
  const out = path.join(ROOT, 'test', 'latex.cjs')
  const { outputFiles } = await build({
    entryPoints: [path.join(ROOT, 'src', 'latex.js')],
    outfile: out,
    write: false,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['fs', 'path', 'os', 'crypto', 'child_process'],
    logLevel: 'silent'
  })
  const module = new Module(out)
  module._compile(outputFiles[0].text, out)
  lib = module.exports
})

test('单篇：ctexart + 宏 + 交叉引用 + 定理环境', () => {
  const r = lib.buildArticleTex(ARTICLE, { fallbackTitle: '01-图.mda' })
  assert.match(r.tex, /\\documentclass\[11pt,a4paper,UTF8\]\{ctexart\}/)
  assert.match(r.tex, /\\newcommand\{\\R\}\{\\mathbb\{R\}\}/, '宏应进入导言区')
  assert.match(r.tex, /\\section\{图与术语\}/)
  assert.match(r.tex, /\\begin\{theorem\}/)
  assert.match(r.tex, /\\begin\{corollary\}\\label\{cor-/, ':::cor 必须落成 corollary 环境')
  assert.match(r.tex, /\\begin\{proposition\}\\label\{prop-/, ':::prop 必须落成 proposition 环境')
  assert.match(r.tex, /\\newtheorem\{corollary\}\{推论\}/, '导言区要定义推论')
  assert.match(r.tex, /\\crefname\{corollary\}\{推论\}\{推论\}/, '引用要显示“推论”')
  assert.match(r.tex, /\\cref\{eq-/, '交叉引用应转成 \\cref')
  assert.equal(r.jobname, '01-图', 'jobname 应净化但保留中文')
})

test('成书：ctexbook + 两章 + 章级定理编号', () => {
  const r = lib.buildBookTex({
    title: '图论组合',
    subtitle: '讲义',
    date: '2026 年 11 月',
    files: [
      { name: '01-图的基本概念.mda', src: ARTICLE },
      {
        name: '02-连通性.mda',
        src: ARTICLE
          .replace('title = "图的基本概念"', 'title = "图的连通性"')
          .replace('# 图与术语 {#sec:术语}', '# 连通性 {#sec:连通}')
      }
    ]
  })
  assert.match(r.tex, /\\documentclass\[11pt,oneside,UTF8\]\{ctexbook\}/)
  assert.equal(r.chapters, 2)
  assert.match(r.tex, /\\chapter\{图的基本概念\}/)
  assert.match(r.tex, /\\chapter\{图的连通性\}/)
  assert.match(r.tex, /\\newtheorem\{theorem\}\{定理\}\[chapter\]/)
  assert.match(r.tex, /\\newtheorem\{corollary\}\{推论\}\[chapter\]/)
  assert.match(r.tex, /\\newtheorem\{proposition\}\{命题\}\[chapter\]/)
  assert.match(r.tex, /\\tcolorboxenvironment\{theorem\}/)
})

test('环境类型大小写不敏感：::: Lem / ::: Figure', () => {
  const r = lib.buildArticleTex('::: Lem {#Lem:a}\n正文\n:::\n\n::: Figure {#fig:b}\n![](x.png)\n:::\n', { fallbackTitle: 'x.mda' })
  assert.match(r.tex, /\\begin\{lemmabox\}/, '::: Lem 应落成 lemmabox')
  assert.match(r.tex, /\\begin\{figure\}/, '::: Figure 应落成 figure')
})

test('标签在同名跨章时不冲突', () => {
  const r = lib.buildBookTex({
    title: 'T',
    files: [
      { name: 'a.mda', src: '# 相同 {#sec:x}\n' },
      { name: 'b.mda', src: '# 相同 {#sec:x}\n' }
    ]
  })
  const labels = [...r.tex.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1])
  assert.equal(labels.length, 2)
  assert.notEqual(labels[0], labels[1], '两章的 sec:x 应映射到不同 label')
})

test('[@key] 引用生成 \\cite 与转义后的 thebibliography，成书合并各章参考文献', () => {
  const bib = new Map([
    ['knuth1984', { author: 'Knuth, Donald E. and Lamport, Leslie', title: 'TeX & Friends_1', publisher: 'Addison-Wesley', year: '1984' }],
    ['unused2025', { author: 'Unused', title: 'Ignored', year: '2025' }]
  ])
  const src = ARTICLE + '\n参考 [@knuth1984] 与 [@missing2026]。\n'
  const r = lib.buildArticleTex(src, { fallbackTitle: 'cite.mda', bib })
  assert.match(r.tex, /\\cite\{knuth1984\}/)
  assert.match(r.tex, /\\cite\{missing2026\}/)
  assert.match(r.tex, /\\begin\{thebibliography\}\{9\}/)
  assert.match(r.tex, /\\bibitem\{knuth1984\} Knuth, D\. E\. \\& Lamport, L\. TeX \\& Friends\\_1\. Addison-Wesley, 1984\./)
  assert.doesNotMatch(r.tex, /unused2025/)

  const book = lib.buildBookTex({
    title: '图论',
    files: [
      { name: '01.mda', src: '# 第一章\n\n见 [@knuth1984]。\n', bib },
      { name: '02.mda', src: '# 第二章\n\n再见 [@knuth1984]。\n', bib }
    ]
  })
  assert.equal((book.tex.match(/\\bibitem\{knuth1984\}/g) || []).length, 1, '成书应去重合并参考文献条目')
})

test('纯英文笔记自动采用 article / book 与英文环境名', () => {
  const enDoc = `+++
title = "Spectral Bounds"
authors = ["Ada Lovelace"]
+++

# Introduction {#sec:intro}

::: theorem {#thm:main}
By @sec:intro, we cite [@knuth1984].
:::
`
  const bib = new Map([['knuth1984', { author: 'Knuth, Donald E.', title: 'The TeXbook', publisher: 'Addison-Wesley', year: '1984' }]])
  const art = lib.buildArticleTex(enDoc, { fallbackTitle: 'bounds.mda', bib })
  assert.match(art.tex, /\\documentclass\[11pt,a4paper\]\{article\}/)
  assert.match(art.tex, /\\newtheorem\{theorem\}\{Theorem\}/)
  assert.match(art.tex, /\\crefname\{equation\}\{Equation\}\{Equation\}/)
  assert.match(art.tex, /\\bibitem\{knuth1984\}/)

  const book = lib.buildBookTex({
    title: 'Lecture Notes',
    files: [{ name: '01-intro.mda', src: enDoc, bib }]
  })
  assert.match(book.tex, /\\documentclass\[11pt,oneside\]\{book\}/)
  assert.match(book.tex, /\\renewcommand\{\\bibname\}\{References\}/)
  assert.match(book.tex, /Compiled Notes/)
})

test('真实 xelatex 编译：临时目录出 PDF，vault 不受污染', { timeout: 240000 }, async (context) => {
  const has = (() => {
    try {
      require_('child_process').execFileSync('xelatex', ['--version'], { stdio: 'ignore', timeout: 20000 })
      return true
    } catch (e) { return false }
  })()
  if (!has) {
    if (process.env.MDA_REQUIRE_LATEX) assert.fail('xelatex is required for this job')
    context.skip('没有 xelatex')
    return
  }

  const bib = new Map([['knuth1984', { author: 'Knuth, Donald E.', title: 'The TeXbook & More_1', publisher: 'Addison-Wesley', year: '1984' }]])
  const { tex, jobname } = lib.buildArticleTex(ARTICLE + '\n引用 [@knuth1984]。\n', { fallbackTitle: 'selftest.mda', bib })
  const { pdf, tmpDir } = await lib.compileTex({ tex, jobname, images: [] })
  try {
    assert.ok(fs.existsSync(pdf), '应生成 PDF')
    assert.ok(fs.statSync(pdf).size > 5000, 'PDF 不应是空文件')
    const files = fs.readdirSync(tmpDir)
    assert.ok(files.includes(jobname + '.tex'))
    assert.ok(files.includes(jobname + '.pdf'))
    // vault 侧只应拿到 PDF：这里的目标在临时目录，验证 collectPdf 只搬 PDF
    const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mda-collect-test-')), 'out.pdf')
    lib.collectPdf(pdf, target, { tmpDir })
    assert.ok(fs.existsSync(target))
    assert.ok(!fs.existsSync(tmpDir), 'collectPdf 应清掉临时目录')
    fs.rmSync(path.dirname(target), { recursive: true, force: true })
  } finally {
    if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
