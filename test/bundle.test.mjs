/**
 * 产物冒烟：在 Node 里用一个 obsidian 桩模块 require 真实的 dist/main.js。
 *
 * 目的不是模拟 Obsidian，而是确认三件事：
 *  1. 打包结果本身是合法 CJS，能被宿主按 `require('obsidian')` 的方式加载；
 *  2. 模块顶层没有在移动端会炸的 Node 调用（fs/path 都是惰性 require）；
 *  3. 默认导出确实是继承 Plugin 的类，且类体里没有语法/引用错误。
 *
 *   node --test test/bundle.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BUNDLE = path.join(ROOT, 'dist', 'main.js')

const STUB = `
class Component {
  constructor() {}
  registerEvent() {}
  registerDomEvent() {}
  register() {}
  addChild(c) { return c }
  load() {}
  unload() {}
}
class Plugin extends Component {
  constructor(app, manifest) { super(); this.app = app; this.manifest = manifest || { dir: '.obsidian/plugins/mda-studio' } }
  registerView() {} registerExtensions() {} addCommand() {} addSettingTab() {}
  registerMarkdownPostProcessor() {} registerObsidianProtocolHandler() {}
  async loadData() { return {} }
  async saveData() {}
  addRibbonIcon() { return document.createElement('div') }
  addStatusBarItem() { return document.createElement('div') }
}
class ItemView extends Component {}
class Modal { constructor() { this.contentEl = {}; this.titleEl = {} } open() {} close() {} }
class Notice { constructor() {} hide() {} }
class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin } }
class Setting { constructor() {} setName() { return this } setDesc() { return this } addText() { return this } addToggle() { return this } addDropdown() { return this } }
class TFile {}
class MarkdownView {}
const Platform = { isDesktopApp: true, isMobile: false }
module.exports = { Component, Plugin, ItemView, Modal, Notice, PluginSettingTab, Setting, TFile, MarkdownView, Platform,
  debounce: (fn) => fn, requestUrl: async () => ({}), normalizePath: (p) => p }
`

test('dist/main.js 能在桩宿主下加载并导出 Plugin 子类', () => {
  assert.ok(fs.existsSync(BUNDLE), '先跑 node build.mjs')

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mda-bundle-'))
  const stubDir = path.join(dir, 'node_modules', 'obsidian')
  fs.mkdirSync(stubDir, { recursive: true })
  fs.writeFileSync(path.join(stubDir, 'package.json'), JSON.stringify({ name: 'obsidian', main: 'index.js' }))
  fs.writeFileSync(path.join(stubDir, 'index.js'), STUB)
  fs.copyFileSync(BUNDLE, path.join(dir, 'main.js'))

  const req = createRequire(path.join(dir, 'noop.cjs'))
  const mod = req('./main.js')
  const PluginClass = mod.default || mod

  assert.equal(typeof PluginClass, 'function', '默认导出应是类')
  assert.ok(PluginClass.prototype instanceof req('obsidian').Plugin, '应继承 obsidian.Plugin')
  assert.equal(typeof PluginClass.prototype.onload, 'function')
  assert.equal(typeof PluginClass.prototype.onunload, 'function')

  // 方法表：命令与自检入口必须在原型上（漏写会让命令面板点了没反应）
  for (const m of ['activeMdaView', 'openInMdaView', 'openBookModal', 'ensureWasmLoaded', 'getExportCss', 'runSelfTest']) {
    assert.equal(typeof PluginClass.prototype[m], 'function', '缺少方法 ' + m)
  }

  fs.rmSync(dir, { recursive: true, force: true })
})
