import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStore, GUEST, materialize } from '../src/data/store.js'
import { newActivity, newExercise, newRoutine, newSection } from '../src/core/model.js'
import { currentStep, recover, startSession, transition } from '../src/core/session.js'

const edit = (kind, value) => ({ kind, id: value.id, update: value })
const exercise = { ...newExercise(), name: 'Custom carry' }
const routine = { ...newRoutine(), name: 'Custom workout', sections: [{ ...newSection(), activities: [newActivity(exercise, 'duration')] }] }

test('guest routine, exercise and active workout survive IndexedDB reopen and stay separate from accounts', async () => {
  const name = crypto.randomUUID()
  const firstStore = createStore(name)
  let active = startSession(routine, 1000)
  active = transition(active, { type: 'start', key: currentStep(active).key }, 2000)
  await firstStore.local(GUEST, [edit('routine', routine), edit('exercise', exercise), { kind: 'active', id: 'current', update: active }])
  await firstStore.close()
  const reopened = createStore(name)
  const data = materialize(await reopened.list(GUEST))
  assert.equal(data.routine[0].name, routine.name)
  assert.equal(data.exercise[0].name, exercise.name)
  assert.equal(recover(data.active[0], 32000).timer.kind, 'review')
  assert.deepEqual(await reopened.list('user:another'), [])
  await reopened.close()
})

test('guest migration copies stable records once and preserves account edits', async () => {
  const store = createStore(crypto.randomUUID())
  await store.local(GUEST, [edit('routine', routine), edit('exercise', exercise)])
  await store.migrate('user:alice')
  await store.local('user:alice', [edit('routine', { ...routine, name: 'Account copy' })])
  await store.migrate('user:alice')
  const records = await store.list('user:alice')
  assert.equal(records.length, 2)
  assert.equal(records.find(record => record.kind === 'routine').payload.name, 'Account copy')
  assert.equal(records.every(record => record.dirty), true)
  assert.equal(materialize(await store.list(GUEST)).routine[0].name, routine.name)
  await store.close()
})

test('simultaneous edits are transactional and oversize writes roll back', async () => {
  const store = createStore(crypto.randomUUID())
  await store.local(GUEST, [edit('routine', { ...routine, seen: 0 })])
  const add = () => store.local(GUEST, [{ kind: 'routine', id: routine.id, update: previous => ({ ...previous, seen: previous.seen + 1 }) }])
  await Promise.all([add(), add(), add()])
  assert.equal(materialize(await store.list(GUEST)).routine[0].seen, 3)
  await assert.rejects(store.local(GUEST, [edit('exercise', exercise), edit('routine', { ...routine, description: 'x'.repeat(701000) })]), /too large/)
  assert.equal(materialize(await store.list(GUEST)).exercise.length, 0)
  await store.close()
})

test('legacy uploads migrate to a separate durable binary cache and can be deleted', async () => {
  const name = crypto.randomUUID()
  const previous = await openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore('records', { keyPath: ['scope', 'key'] }).createIndex('scope', 'scope')
    },
  })
  await previous.put('records', {
    scope: GUEST, key: 'media_legacy', kind: 'media', id: 'legacy', revision: 0, version: crypto.randomUUID(),
    payload: { id: 'legacy', name: 'Legacy JPEG', src: 'data:image/jpeg;base64,/9j/2Q==' },
  })
  previous.close()
  const store = createStore(name)
  const [row] = await store.list(GUEST)
  assert.deepEqual(row.payload, { id: 'legacy', name: 'Legacy JPEG', type: 'image/jpeg', size: 4 })
  const file = await store.getImage(GUEST, 'legacy')
  assert.deepEqual(file.bytes, Uint8Array.of(255, 216, 255, 217))
  await store.migrate('user:alice')
  assert.deepEqual((await store.getImage('user:alice', 'legacy')).bytes, file.bytes)
  await store.close()
  const reopened = createStore(name)
  assert.deepEqual((await reopened.getImage(GUEST, 'legacy')).bytes, file.bytes)
  await reopened.local(GUEST, [{ kind: 'media', id: 'legacy', update: null }])
  assert.equal(await reopened.getImage(GUEST, 'legacy'), null)
  await reopened.close()
})

test('an oversized attachment aborts the entire routine save', async () => {
  const store = createStore(crypto.randomUUID())
  const bytes = new Uint8Array(300001)
  bytes.set([255, 216, 255])
  const photo = { id: 'oversize', name: 'Oversized JPEG', type: 'image/jpeg', size: bytes.length, bytes }
  await assert.rejects(store.local(GUEST, [edit('routine', { ...routine, cover: photo.id }), edit('media', photo)]), /invalid|300 KB/)
  assert.equal((await store.list(GUEST)).length, 0)
  await store.close()
})

test('downloaded bytes are scoped to their metadata revision and invalidated on replacement', async () => {
  const store = createStore(crypto.randomUUID())
  const scope = 'user:image-owner'
  const other = 'user:another'
  const file = { id: 'photo', name: 'Test JPEG', type: 'image/jpeg', size: 4, bytes: Uint8Array.of(255, 216, 255, 217) }
  const { bytes, ...payload } = file
  const metadata = { id: file.id, key: 'media_photo', kind: 'media', revision: 1, version: crypto.randomUUID(), payload }
  await store.receive(scope, [metadata])
  assert.equal((await store.getImage(scope, file.id)).bytes, null)
  assert.equal(await store.cacheImage(other, { ...file, version: metadata.version }), false)
  assert.equal(await store.cacheImage(scope, { ...file, version: metadata.version }), true)
  assert.deepEqual((await store.getImage(scope, file.id)).bytes, bytes)
  await store.receive(scope, [{ ...metadata, revision: 2, version: crypto.randomUUID() }])
  assert.equal((await store.getImage(scope, file.id)).bytes, null)
  await store.close()
})
