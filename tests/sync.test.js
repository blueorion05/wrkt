import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore } from '../src/data/store.js'
import { flushRecords } from '../src/data/sync.js'

const put = (store, scope, name) => store.local(scope, [{ kind: 'routine', id: 'a', update: { id: 'a', name } }])
const scope = 'user:alice'

test('offline records remain pending until a server acknowledgment and conflicts need an explicit resolution', async () => {
  const store = createStore(crypto.randomUUID())
  await put(store, scope, 'Local title')
  await assert.rejects(flushRecords(store, scope, 'alice', async () => { throw new Error('offline') }), /offline/)
  let [row] = await store.list(scope)
  assert.equal(row.dirty, true)
  const remote = { key: row.key, kind: row.kind, id: row.id, revision: 2, version: crypto.randomUUID(), payload: { id: 'a', name: 'Remote title' } }
  await flushRecords(store, scope, 'alice', async () => ({ conflict: remote }))
  ;[row] = await store.list(scope)
  assert.equal(row.conflict.payload.name, 'Remote title')
  assert.equal(row.payload.name, 'Local title')
  await store.resolve(scope, row.key, true)
  await flushRecords(store, scope, 'alice', async (_, sent) => {
    assert.equal(sent.revision, 2)
    return { revision: 3 }
  })
  ;[row] = await store.list(scope)
  assert.equal(row.dirty, false)
  assert.equal(row.revision, 3)
  await store.close()
})

test('an acknowledgment cannot clear a newer local edit', async () => {
  const store = createStore(crypto.randomUUID())
  await put(store, scope, 'Old title')
  await flushRecords(store, scope, 'alice', async () => {
    await put(store, scope, 'New title')
    return { revision: 1 }
  })
  const [row] = await store.list(scope)
  assert.equal(row.dirty, true)
  assert.equal(row.revision, 1)
  assert.equal(row.payload.name, 'New title')
  await store.close()
})

test('a verified remote removal purges an observed record without erasing a newer revision', async () => {
  const store = createStore(crypto.randomUUID())
  const remote = { key: 'routine_a', kind: 'routine', id: 'a', revision: 3, version: crypto.randomUUID(), payload: { id: 'a', name: 'Cloud routine' } }
  await store.receive(scope, [remote])
  await store.receive(scope, [], [{ ...remote, revision: 2 }])
  assert.equal((await store.list(scope)).length, 1)
  await store.receive(scope, [], [remote])
  assert.equal((await store.list(scope)).length, 0)
  await store.close()
})

test('offline history deletion wins over concurrent edits and remains scoped to its account', async () => {
  const store = createStore(crypto.randomUUID())
  const log = { key: 'history_run', kind: 'history', id: 'run', revision: 1, version: crypto.randomUUID(), payload: { id: 'run', notes: '' } }
  await store.receive(scope, [log])
  await store.receive('user:bob', [log])
  await store.local(scope, [{ kind: 'history', id: 'run', update: null }])
  await store.receive(scope, [{ ...log, revision: 2, version: crypto.randomUUID(), payload: { id: 'run', notes: 'Cloud edit' } }])
  const [pending] = await store.list(scope)
  assert.equal(pending.payload, null)
  assert.equal(pending.revision, 2)
  assert.equal(pending.conflict, null)
  await flushRecords(store, scope, 'alice', async (_, row) => {
    assert.equal(row.payload, null)
    return { revision: 3 }
  })
  await store.receive(scope, [log])
  assert.equal((await store.list(scope))[0].payload, null)
  assert.equal((await store.list('user:bob'))[0].payload.id, 'run')
  assert.deepEqual(await store.list('guest'), [])
})

test('failed image upload defers its referencing routine and allows unrelated offline records to sync', async () => {
  const store = createStore(crypto.randomUUID())
  const photo = { id: 'photo', name: 'Test JPEG', type: 'image/jpeg', size: 4, bytes: Uint8Array.of(255, 216, 255, 217) }
  await store.local(scope, [
    { kind: 'routine', id: 'a', update: { id: 'a', name: 'Offline', cover: photo.id, sections: [] } },
    { kind: 'media', id: photo.id, update: photo },
    { kind: 'measurement', id: 'b', update: { id: 'b', value: 123 } },
  ])
  const first = []
  await assert.rejects(flushRecords(store, scope, 'alice', async (_, record, file) => {
    first.push(record.kind)
    if (record.kind === 'media') {
      assert.deepEqual(file.bytes, photo.bytes)
      throw new Error('quota reached')
    }
    return { revision: 1 }
  }), /quota/)
  assert.deepEqual(first, ['media', 'measurement'])
  const retried = []
  await flushRecords(store, scope, 'alice', async (_, record) => {
    retried.push(record.kind)
    return { revision: 1 }
  })
  assert.deepEqual(retried, ['media', 'routine'])
  assert.equal((await store.list(scope)).filter(record => record.dirty).length, 0)
  await store.close()
})
