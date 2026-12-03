/**
 * 预览交互件测试：锚点解析、浮层定位、真实文档里的引用能否解析到目标。
 *   node --test test/preview-ux.test.mjs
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
const NOTE = path.join(ROOT, 'examples', 'Quick Start.mda')

let ux
let dom

before(async () => {
  dom = new JSDOM('<!DOCTYPE html><body></body>', { url: 'https://localhost/' })
  for (const k of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'getComputedStyle']) {
    globalThis[k] = k === 'window' ? dom.window : dom.window[k]
  }
  globalThis.CSS = dom.window.CSS || {}
  if (typeof globalThis.CSS.escape !== 'function') {
    globalThis.CSS.escape = (s) => String(s).replace(/[^a-zA-Z0-9_\u00A0-\uFFFF-]/g, (c) => '\\' + c)
  }
  ux = await import(pathToFileURL(path.join(ROOT, 'src', 'preview-ux.js')).href)
})

test('锚点解析：只认 # 开头，并解百分号编码', () => {
  assert.equal(ux.parseAnchorHref('#thm-x'), 'thm-x')
  assert.equal(ux.parseAnchorHref('#' + encodeURIComponent('定理 2')), '定理 2')
  assert.equal(ux.parseAnchorHref('https://example.com/#a'), null)
  assert.equal(ux.parseAnchorHref('#'), null)
  assert.equal(ux.parseAnchorHref(''), null)
})

test('目标解析：中文 id、编码 id 都能命中，缺失返回 null', () => {
  const host = document.createElement('div')
  host.innerHTML = '<div class="mdatheorem-like" id="thm-特征值分离定理">定理 2</div>'
  assert.ok(ux.resolveRefTarget(host, '#thm-特征值分离定理'))
  assert.ok(ux.resolveRefTarget(host, '#' + encodeURIComponent('thm-特征值分离定理')), '编码过的 href 也要能命中')
  assert.equal(ux.resolveRefTarget(host, '#thm-不存在'), null)
})

test('浮层定位：默认在下方，贴底翻到上方，横向夹在视口内', () => {
  const viewport = { width: 1000, height: 800 }
  const below = ux.tipPosition({ left: 100, top: 100, bottom: 130 }, 300, 200, viewport)
  assert.equal(below.left, 100)
  assert.equal(below.top, 138)

  const flip = ux.tipPosition({ left: 100, top: 700, bottom: 730 }, 300, 200, viewport)
  assert.equal(flip.top, 492, '下方放不下应翻到上方')

  const right = ux.tipPosition({ left: 950, top: 100, bottom: 130 }, 300, 200, viewport)
  assert.equal(right.left, 692, '右边界应留 8px')
  const leftEdge = ux.tipPosition({ left: 0, top: 100, bottom: 130 }, 300, 200, viewport)
  assert.equal(leftEdge.left, 8)
})

test('容器内滚动：算出的 scrollTop 不会为负', () => {
  const container = { scrollTop: 100, getBoundingClientRect: () => ({ top: 50 }) }
  const target = { getBoundingClientRect: () => ({ top: 400 }) }
  assert.equal(ux.scrollTopFor(target, container), 100 + 350 - 12)

  const above = { getBoundingClientRect: () => ({ top: -500 }) }
  assert.equal(ux.scrollTopFor(above, container), 0, '目标在容器上方时不应出现负 scrollTop')
})

test('id 归一化：大小写、空格、中文标点不影响匹配', () => {
  assert.equal(ux.normalizeLabelId('Lem:Alon-Chung'), ux.normalizeLabelId('Lem-Alon-Chung'))
  assert.equal(ux.normalizeLabelId('LEM:ALON'), 'lem-alon')
  assert.equal(ux.normalizeLabelId('eq:a、b'), 'eq-a-b')
  assert.equal(ux.normalizeLabelId('eq:含 空格'), 'eq-含-空格')
  assert.equal(ux.normalizeLabelId('sec:'), 'sec')
})

test('回归：{#Lem:Alon-Chung} 这种大写标签也能查到编号', async () => {
  const local = new JSDOM('<!DOCTYPE html><body></body>', { url: 'https://localhost/' })
  for (const k of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'getComputedStyle']) {
    globalThis[k] = k === 'window' ? local.window : local.window[k]
  }
  globalThis.CSS = local.window.CSS || {}
  if (typeof globalThis.CSS.escape !== 'function') {
    globalThis.CSS.escape = (s) => String(s).replace(/[^a-zA-Z0-9_\u00A0-\uFFFF-]/g, (c) => '\\' + c)
  }

  const r = await import(pathToFileURL(path.join(ROOT, 'src', 'renderer.js')).href)
  await r.ensureWasm({ loadBytes: () => fs.readFileSync(require.resolve('markdown-academic/pkg/markdown_academic_bg.wasm')) })
  const html = r.renderDocument('::: Lem {#Lem:Alon-Chung}\n正文\n:::\n\n::: lem {#lem:另一个}\n正文\n:::\n', { bib: new Map(), isZh: true })

  const host = local.window.document.createElement('div')
  host.innerHTML = html

  // 渲染器保留大小写：id 是 Lem-Alon-Chung，不是 lem-alon-chung
  assert.ok(host.querySelector('#Lem-Alon-Chung'), '渲染器应保留标签大小写')

  const index = ux.buildIdIndex(host)
  const upper = index.get(ux.normalizeLabelId('lem:Alon-Chung'))
  const lower = index.get(ux.normalizeLabelId('lem:另一个'))
  assert.ok(upper, '小写查询应命中大写 id')
  assert.ok(lower)

  const header = upper.querySelector('.mdaenv-header')
  assert.ok(header)
  assert.match(header.textContent, /引理\s*1/, '标题应中文化并带编号')
})

test('公开样例：交叉引用都能解析到对应目标', async () => {
  const local = new JSDOM('<!DOCTYPE html><body><article class="mdadocument" id="host"></article></body>', { url: 'https://localhost/' })
  for (const k of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'DOMParser', 'getComputedStyle']) {
    globalThis[k] = k === 'window' ? local.window : local.window[k]
  }

  const r = await import(pathToFileURL(path.join(ROOT, 'src', 'renderer.js')).href)
  await r.ensureWasm({ loadBytes: () => fs.readFileSync(require.resolve('markdown-academic/pkg/markdown_academic_bg.wasm')) })
  const html = r.renderDocument(fs.readFileSync(NOTE, 'utf8'), { bib: new Map(), isZh: true })

  const host = local.window.document.getElementById('host')
  host.innerHTML = html
  const refs = [...host.querySelectorAll('a.mdaref[href^="#"]')]
  assert.ok(refs.length > 0, '样例里应有引用')

  let resolved = 0
  for (const a of refs) if (ux.resolveRefTarget(host, a.getAttribute('href'))) resolved += 1
  assert.equal(resolved, refs.length, `所有 ${refs.length} 处引用都应能解析到目标（悬空的不会渲染成 mdaref）`)
})
