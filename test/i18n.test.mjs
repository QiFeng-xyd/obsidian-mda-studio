import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { resolveLocale, messages } = await import(pathToFileURL(path.join(ROOT, 'src', 'i18n.js')).href)
const { PREFIX_ORDER } = await import(pathToFileURL(path.join(ROOT, 'src', 'label-actions.js')).href)

test('resolveLocale honors explicit override and falls back to host language', () => {
  assert.equal(resolveLocale('zh', 'en'), 'zh')
  assert.equal(resolveLocale('en', 'zh-CN'), 'en')
  assert.equal(resolveLocale('auto', 'zh'), 'zh')
  assert.equal(resolveLocale('auto', 'zh-CN'), 'zh')
  assert.equal(resolveLocale('auto', 'zh-TW'), 'zh')
  assert.equal(resolveLocale('auto', 'en'), 'en')
  assert.equal(resolveLocale('auto', 'fr'), 'en')
  assert.equal(resolveLocale('auto', ''), 'en')
})

test('zh and en dictionaries share complete keys and label prefixes', () => {
  const zh = messages('zh')
  const en = messages('en')
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const prefix of PREFIX_ORDER) {
    assert.ok(zh.prefixNames[prefix], 'missing zh prefix: ' + prefix)
    assert.ok(en.prefixNames[prefix], 'missing en prefix: ' + prefix)
  }
})
