import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { JSDOM } from 'jsdom'
import { cleanDocument, standaloneHtml } from '../src/document-html.js'
import { assertLocalOutput, resolveLocalImage } from '../src/local-assets.js'

test('untrusted HTML admits typography and resolved local images only', () => {
  const dom = new JSDOM()
  const tpl = dom.window.document.createElement('template')
  tpl.innerHTML = `<h1 id="heading" style="color:red" onclick="no">Heading</h1>
<a href="file:///private">blocked</a><a href="#heading">jump</a><a href="https://example.test">outside</a>
<img src="figure.png" srcset="https://example.test/pixel" onerror="no" alt="diagram">
<img src="https://example.test/pixel" alt="remote"><iframe src="https://example.test"></iframe>
<svg><title>foreign markup</title></svg><script>not rendered</script>`
  const image = 'data:image/png;base64,AA=='
  cleanDocument(tpl.content, (src) => src === 'figure.png' ? image : null)
  const result = tpl.innerHTML
  assert.match(result, /<h1 id="heading">Heading<\/h1>/)
  assert.match(result, /<a>blocked<\/a>/)
  assert.match(result, /href="#heading"/)
  assert.match(result, /target="_blank" rel="noopener noreferrer"/)
  assert.equal(tpl.content.querySelectorAll('img').length, 1)
  assert.equal(tpl.content.querySelector('img').getAttribute('src'), image)
  assert.doesNotMatch(result, /srcset|onerror|onclick|iframe|style=|<svg|<script|file:/)
  const exported = standaloneHtml('A & B < C', '.mdadocument{color:black}', result, false)
  const parsed = new JSDOM(exported)
  assert.equal(parsed.window.document.title, 'A & B < C')
  assert.equal(parsed.window.document.querySelector('img').getAttribute('src'), image)
  assert.match(exported, /img-src data:/)
  parsed.window.close()
  dom.window.close()
})

test('asset reads and output reject paths outside the vault and through links', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mda-assets-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const vault = path.join(tmp, 'vault')
  const note = path.join(vault, 'notes')
  const outside = path.join(tmp, 'outside')
  fs.mkdirSync(note, { recursive: true })
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(vault, 'figure one.png'), 'image')
  fs.writeFileSync(path.join(outside, 'not-a-note.png'), 'outside')
  fs.symlinkSync(outside, path.join(vault, 'junction'), 'junction')
  const resolve = (s) => resolveLocalImage(fs, path, vault, note, s)
  assert.equal(resolve('../figure%20one.png').rel, 'figure one.png')
  assert.equal(resolve('../junction/not-a-note.png'), null)
  assert.equal(resolve('%2e%2e/%2e%2e/outside/not-a-note.png'), null)
  assert.equal(resolve('https://example.test/image.png'), null)
  assert.throws(() => assertLocalOutput(fs, path, vault, path.join(vault, 'junction', 'out.pdf')))
  assert.doesNotThrow(() => assertLocalOutput(fs, path, vault, path.join(note, 'doc.pdf')))
})
