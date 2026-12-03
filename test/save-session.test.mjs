import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SaveSession } from '../src/save-session.js'

function mockVault(start) {
  let disk = start
  let tail = Promise.resolve()
  return {
    get disk() { return disk },
    process(file, fn) {
      const next = tail.then(() => { disk = fn(disk); return disk })
      tail = next.catch(() => {})
      return next
    }
  }
}

test('two editors on one file cannot silently overwrite even without a time gap', async () => {
  const file = { path: 'a.mda' }
  const vault = mockVault('initial')
  const a = new SaveSession(vault, file, vault.disk)
  const b = new SaveSession(vault, file, vault.disk)
  a.text = 'edit A'
  b.text = 'edit B'
  const results = await Promise.all([a.commit(), b.commit()])
  assert.deepEqual(results, [{ saved: true }, { conflict: 'edit A' }])
  assert.equal(vault.disk, 'edit A')
  assert.equal(b.dirty, true)
  a.text = 'newer edit'
  await a.commit()
  assert.deepEqual(await b.commit(results[1].conflict), { conflict: 'newer edit' })
  assert.deepEqual(await b.commit('newer edit'), { saved: true })
  assert.equal(vault.disk, 'edit B')
})

test('only the snapshot that was written becomes clean, and CRLF is kept', async () => {
  const file = { path: 'a.mda' }
  const vault = mockVault('old\r\n')
  const edit = new SaveSession(vault, file, vault.disk)
  assert.equal(edit.dirty, false)
  edit.text = 'first edit\n'
  const deferred = edit.commit()
  edit.text = 'second edit\n'
  assert.deepEqual(await deferred, { saved: true })
  assert.equal(vault.disk, 'first edit\r\n')
  assert.equal(edit.dirty, true)
  assert.deepEqual(await edit.commit(), { saved: true })
  assert.equal(vault.disk, 'second edit\r\n')
  assert.equal(edit.dirty, false)
})
