import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import Module, { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

const built = fileURLToPath(new URL('../dist/', import.meta.url))
const require = createRequire(import.meta.url)

async function install(context, persisted) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mda-three-files-'))
  context.after(() => fs.rm(root, { recursive: true, force: true }))
  const dir = '.obsidian/plugins/mda-studio'
  await fs.mkdir(path.join(root, dir), { recursive: true })
  const assets = ['main.js', 'manifest.json', 'styles.css']
  assert.deepEqual((await fs.readdir(built)).sort(), assets)
  for (const file of assets) await fs.copyFile(path.join(built, file), path.join(root, dir, file))
  const reads = []
  const files = new Map()
  const commands = new Map()
  const events = new Map()
  let settings = persisted
  const vault = {
    getAbstractFileByPath: (name) => files.get(name),
    create: async (name, text) => {
      assert.ok(!files.has(name), 'must not overwrite an existing file')
      const f = { path: name, text }
      files.set(name, f)
      return f
    },
    adapter: {
      read: async (name) => {
        reads.push(name)
        return fs.readFile(path.join(root, name), 'utf8')
      },
      write: async (name, text) => fs.writeFile(path.join(root, name), text)
    }
  }
  const app = { vault, workspace: { on: (name, listener) => events.set(name, listener) } }
  class Plugin {
    constructor(app, manifest) { Object.assign(this, { app, manifest }) }
    registerView(type, makeView) { this.makeView = makeView }
    registerExtensions(extensions) { this.extensions = extensions }
    addSettingTab() {}
    addCommand(cmd) { commands.set(cmd.id, cmd) }
    registerEvent() {}
    addRibbonIcon(icon, title, callback) { this.ribbon = callback }
    addStatusBarItem() {
      const button = { text: '', setText(v) { this.text = v } }
      return { addClass() {}, createEl: () => button, firstElementChild: button }
    }
    async loadData() { return settings }
    async saveData(next) { settings = structuredClone(next) }
  }
  class TFolder {}
  const stub = {
    Plugin,
    TFolder,
    ItemView: class {},
    Modal: class {},
    PluginSettingTab: class {},
    Notice: class {},
    Platform: { isDesktopApp: true },
    normalizePath: (p) => path.posix.normalize(p)
  }
  const target = path.join(root, dir, 'main.js')
  const cjs = new Module(target)
  cjs.require = (specifier) => specifier === 'obsidian' ? stub : require(specifier)
  cjs._compile(await fs.readFile(target, 'utf8'), target)
  const manifest = JSON.parse(await fs.readFile(path.join(root, dir, 'manifest.json'), 'utf8'))
  const plugin = new cjs.exports.default(app, { ...manifest, dir })
  await plugin.onload()
  return { plugin, reads, commands, events, root, dir, settings: () => settings, files, TFolder }
}

test('clean install has desktop metadata, commands, and a lazy offline renderer', async (t) => {
  const { plugin, reads, commands, events, root, dir } = await install(t)
  assert.equal(plugin.manifest.isDesktopOnly, true)
  assert.deepEqual(plugin.extensions, ['mda'])
  assert.ok(commands.has('create-note'))
  assert.ok(commands.has('recover-draft'))
  assert.equal(typeof plugin.ribbon, 'function')
  assert.ok(events.has('file-menu'))
  assert.deepEqual(reads, [])
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => assert.fail('network is disabled')
  try {
    const report = await plugin.runSelfTest(false)
    assert.equal(report.ok, true)
    assert.deepEqual(report.steps[0].value.hasEnv, true)
    assert.deepEqual(report.steps[0].value.hasEq, true)
    assert.deepEqual(report.steps[0].value.hasRef, true)
    assert.equal(JSON.parse(await fs.readFile(path.join(root, dir, 'selftest.json'))).ok, true)
    const css = await plugin.getExportCss()
    assert.match(css, /data:font\/woff2;base64,/)
    assert.match(css, /\.mdadocument/)
    assert.doesNotMatch(css, /url\(fonts\//)
    assert.deepEqual(reads, [dir + '/styles.css'])
  } finally { globalThis.fetch = originalFetch }
})

test('draft persistence uses the same settings write queue, and recovery never overwrites', async (t) => {
  const { plugin, settings, files, TFolder } = await install(t, { autoSave: false, language: 'zh' })
  const folder = Object.assign(new TFolder(), { path: 'project' })
  const original = { path: 'project/doc.mda', text: 'unchanged' }
  files.set(folder.path, folder)
  files.set(original.path, original)
  files.set('project/doc (恢复).mda', { text: 'prior recovery' })
  await Promise.all([plugin.keepDraft(original.path, 'draft A'), plugin.keepDraft(original.path, 'draft B')])
  assert.equal(settings().autoSave, false)
  assert.equal(settings().drafts.length, 2)
  const file = await plugin.recoverDraft(plugin.drafts[0])
  assert.equal(file.path, 'project/doc (恢复) 2.mda')
  assert.equal(file.text, 'draft A')
  assert.equal(files.get(original.path).text, 'unchanged')
  assert.deepEqual(settings().drafts.map((draft) => draft.text), ['draft B'])
})

test('language setting switches plugin strings and updates draft status immediately', async (t) => {
  const { plugin } = await install(t, { language: 'en' })
  assert.equal(plugin.locale(), 'en')
  assert.equal(plugin.t().modeSplit, 'Split')
  await plugin.keepDraft('doc.mda', 'draft text')
  assert.equal(plugin.draftStatus.firstElementChild.text, 'Recover MDA drafts (1)')
  plugin.settings.language = 'zh'
  plugin.refreshLocale()
  assert.equal(plugin.locale(), 'zh')
  assert.equal(plugin.t().modeSplit, '分栏')
  assert.equal(plugin.draftStatus.firstElementChild.text, '恢复 MDA 草稿（1）')
})

test('view refuses hidden renders and catches up once in its own document', async (t) => {
  const { plugin } = await install(t)
  const view = plugin.makeView(null)
  const dom = new JSDOM('<article></article>')
  t.after(() => dom.window.close())
  let src = 'first'
  let layouts = 0
  let renders = 0
  let hidden = true
  const doc = dom.window.document
  Object.defineProperty(doc, 'hidden', { get: () => hidden })
  const previewEl = doc.querySelector('article')
  previewEl.getClientRects = () => hidden ? [] : [{}]
  Object.assign(view, {
    ready: true, mode: 'editor', previewEl, file: { path: 'a.mda' },
    editor: { getValue: () => src },
    updateSidebar() {}, readBib: async () => new Map(), hideRefTip() {},
    buildPreviewIndex() {}, renderLabelGroups() {},
    schedulePreviewLayout() { layouts++ },
    makeTemplate(text, file, owner) {
      renders++
      assert.equal(owner, doc)
      const tpl = owner.createElement('template')
      tpl.content.append(text)
      return tpl
    }
  })
  await view.renderNow()
  hidden = false
  await view.renderNow()
  assert.equal(renders, 0)
  view.mode = 'split'
  hidden = true
  await view.renderNow()
  src = 'latest'
  hidden = false
  await view.renderNow()
  await view.renderNow()
  assert.equal(previewEl.textContent, 'latest')
  assert.equal(renders, 1)
  assert.equal(layouts, 1)
})
