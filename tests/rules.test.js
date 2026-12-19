import test, { after, before } from 'node:test'
import { readFile } from 'node:fs/promises'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import assert from 'node:assert/strict'
import { Bytes, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where, writeBatch } from 'firebase/firestore'

let env
const run = crypto.randomUUID()
const aliceUid = `alice-${run}`
const bobUid = `bob-${run}`
const privateDoc = (db, uid, key = 'routine_test') => doc(db, 'users', uid, 'records', key)
const base = () => ({ kind: 'routine', id: 'test', version: crypto.randomUUID(), revision: 1, deleted: false, payload: '{"id":"test","name":"Private routine"}' })
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-wrkt', firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') } })
})
after(() => env?.cleanup())

test('private reads and writes are restricted to the owner across all record kinds', async () => {
  const alice = env.authenticatedContext(aliceUid).firestore()
  const bob = env.authenticatedContext(bobUid).firestore()
  const visitor = env.unauthenticatedContext().firestore()
  await assertSucceeds(setDoc(privateDoc(alice, aliceUid), base()))
  await assertSucceeds(getDoc(privateDoc(alice, aliceUid)))
  await assertFails(getDoc(privateDoc(bob, aliceUid)))
  await assertFails(getDoc(privateDoc(visitor, aliceUid)))
  await assertFails(getDocs(collection(bob, 'users', aliceUid, 'records')))
  await assertFails(setDoc(privateDoc(bob, aliceUid), { ...base(), revision: 2 }))
  await assertFails(deleteDoc(privateDoc(bob, aliceUid)))
  const photo = { ...base(), kind: 'media', id: 'photo', payload: '{"id":"photo","src":"data:image/jpeg;base64,abcd"}' }
  await assertSucceeds(setDoc(privateDoc(alice, aliceUid, 'media_photo'), photo))
  await assertFails(getDoc(privateDoc(bob, aliceUid, 'media_photo')))
  await assertFails(setDoc(privateDoc(alice, aliceUid, 'media_bad'), { ...photo, id: 'bad', payload: 'x'.repeat(242001) }))
  await assertSucceeds(deleteDoc(privateDoc(alice, aliceUid, 'media_photo')))
})

test('private envelope validation rejects unknown fields, invalid IDs, mismatched revisions and bad tombstones', async () => {
  const alice = env.authenticatedContext(aliceUid).firestore()
  const ref = privateDoc(alice, aliceUid, 'routine_revision')
  const record = { ...base(), id: 'revision' }
  await assertFails(setDoc(ref, { ...record, extra: true }))
  await assertFails(setDoc(ref, { ...record, id: 'wrong' }))
  await assertFails(setDoc(ref, { ...record, revision: 3 }))
  await assertSucceeds(setDoc(ref, record))
  await assertFails(setDoc(ref, { ...record, revision: 3 }))
  await assertFails(setDoc(ref, { ...record, revision: 2, deleted: true }))
  await assertSucceeds(setDoc(ref, { ...record, revision: 2, deleted: true, payload: 'null' }))
})

test('anyone with a link can fetch a snapshot, ownership controls publishing, listing and revocation', async () => {
  const alice = env.authenticatedContext(aliceUid).firestore()
  const bob = env.authenticatedContext(bobUid).firestore()
  const visitor = env.unauthenticatedContext().firestore()
  const share = db => doc(db, 'shares', `share_${run}`)
  const payload = { owner: aliceUid, payload: '{"version":2}', created: Date.now(), imageIds: [] }
  await assertFails(setDoc(share(visitor), payload))
  await assertFails(setDoc(share(bob), payload))
  await assertSucceeds(setDoc(share(alice), payload))
  await assertSucceeds(getDoc(share(visitor)))
  await assertFails(getDocs(collection(visitor, 'shares')))
  await assertFails(getDocs(collection(alice, 'shares')))
  await assertSucceeds(getDocs(query(collection(alice, 'shares'), where('owner', '==', aliceUid))))
  await assertFails(deleteDoc(share(bob)))
  await assertFails(setDoc(share(alice), { ...payload, owner: bobUid }))
  await assertSucceeds(deleteDoc(share(alice)))
})

function imageWrite(db, uid, { id = 'pic', size = 4, value, bytes = size, count = 1, revision = 1, tombstone = false } = {}) {
  const version = crypto.randomUUID()
  const content = value ?? Bytes.fromUint8Array(new Uint8Array(size))
  const batch = writeBatch(db)
  const ref = doc(db, 'users', uid, 'images', id)
  batch.set(privateDoc(db, uid, `media_${id}`), {
    ...base(), id, kind: 'media', revision, version, deleted: tombstone,
    payload: tombstone ? 'null' : JSON.stringify({ id, name: 'test', type: 'image/webp', size }),
  })
  if (tombstone) batch.delete(ref)
  else batch.set(ref, { content, type: 'image/webp', name: 'test', size, version })
  batch.set(doc(db, 'users', uid, 'imageUsage', 'current'), { imageId: id, bytes, count, revision })
  return batch.commit()
}

test('native images require exact byte length, an owner and an atomic quota adjustment', async () => {
  const uid = `img-owner-${run}`
  const writer = env.authenticatedContext(uid).firestore()
  const outsider = env.authenticatedContext('img-outsider').firestore()
  const visitor = env.unauthenticatedContext().firestore()
  const ref = db => doc(db, 'users', uid, 'images', 'pic')
  await assertFails(imageWrite(outsider, uid))
  await assertFails(imageWrite(writer, uid, { size: 300001 }))
  await assertFails(imageWrite(writer, uid, { size: 4, value: 'AAAA' }))
  await assertFails(imageWrite(writer, uid, { size: 4, value: Bytes.fromUint8Array(new Uint8Array(6)) }))
  await assertFails(imageWrite(writer, uid, { size: 4, count: 201 }))
  await assertFails(imageWrite(writer, uid, { size: 4, bytes: 1 }))
  await assertSucceeds(imageWrite(writer, uid, { size: 300000 }))
  const saved = await assertSucceeds(getDoc(ref(writer)))
  assert.equal(saved.data().content.toUint8Array().length, 300000)
  await assertFails(getDoc(ref(outsider)))
  await assertFails(getDoc(ref(visitor)))
  await assertFails(deleteDoc(ref(writer)))
  await assertSucceeds(imageWrite(writer, uid, { bytes: 0, count: 0, revision: 2, tombstone: true }))
  assert.equal((await getDoc(ref(writer))).exists(), false)
})

test('public image copies use bytes, are limited to declared IDs, and revoke with the link', async () => {
  const uid = `share-image-owner-${run}`
  const writer = env.authenticatedContext(uid).firestore()
  const visitor = env.unauthenticatedContext().firestore()
  const share = `with_image_${run}`
  const parent = db => doc(db, 'shares', share)
  const image = db => doc(db, 'shares', share, 'sharedImages', 'pic')
  const fields = { owner: uid, payload: '{"version":2}', created: Date.now(), imageIds: ['pic'] }
  const item = { content: Bytes.fromUint8Array(Uint8Array.of(1, 2, 3, 4)), type: 'image/jpeg', name: 'Test', size: 4 }
  await assertFails(setDoc(parent(writer), { ...fields, imageIds: ['1', '2', '3', '4', '5'] }))
  const publish = writeBatch(writer)
  publish.set(parent(writer), fields)
  publish.set(image(writer), item)
  await assertSucceeds(publish.commit())
  await assertSucceeds(getDoc(image(visitor)))
  await assertFails(setDoc(doc(writer, 'shares', share, 'sharedImages', 'other'), item))
  await assertFails(getDocs(collection(visitor, 'shares', share, 'sharedImages')))
  const revoke = writeBatch(writer)
  revoke.delete(image(writer))
  revoke.delete(parent(writer))
  await assertSucceeds(revoke.commit())
  await assertFails(getDoc(image(visitor)))
})
