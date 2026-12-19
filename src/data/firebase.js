import { initializeApp } from 'firebase/app'
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  connectAuthEmulator, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, GoogleAuthProvider, signInWithPopup,
  reauthenticateWithCredential, EmailAuthProvider, reauthenticateWithPopup, updateProfile, deleteUser, signOut,
} from 'firebase/auth'
import {
  Bytes, getFirestore, connectFirestoreEmulator, collection, doc, getDocFromServer, getDocsFromServer,
  runTransaction, query, where, limit, writeBatch, onSnapshot,
} from 'firebase/firestore'
import { enforceImageUsage, imageId, imageMetadata, shareImageLimit, validateImage } from './media.js'
import { kinds, recordKey, serialize } from './store.js'

const env = import.meta.env ?? {}
const emulators = env.VITE_FIREBASE_EMULATORS === 'true'
const config = emulators ? { apiKey: 'demo-wrkt-local', projectId: 'demo-wrkt', authDomain: 'demo-wrkt.firebaseapp.com' } : {
  apiKey: env.VITE_FIREBASE_API_KEY, projectId: env.VITE_FIREBASE_PROJECT_ID,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, appId: env.VITE_FIREBASE_APP_ID,
}
export const configured = Boolean(config.apiKey && config.projectId && config.authDomain)
const app = configured ? initializeApp(config) : null
export const auth = app ? initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
}) : null
const db = app ? getFirestore(app) : null
if (emulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}
const google = () => new GoogleAuthProvider()
const records = uid => collection(db, 'users', uid, 'records')
const images = uid => collection(db, 'users', uid, 'images')
const usageDoc = uid => doc(db, 'users', uid, 'imageUsage', 'current')
const shares = () => collection(db, 'shares')
const sharedImage = (shareId, id) => doc(db, 'shares', shareId, 'sharedImages', id)

export function emailAuth(email, password, create) {
  return create ? createUserWithEmailAndPassword(auth, email, password) : signInWithEmailAndPassword(auth, email, password)
}
export const googleAuth = () => signInWithPopup(auth, google())
export const resetPassword = email => sendPasswordResetEmail(auth, email, { url: new URL('/profile', location.origin).href })
export const logout = () => signOut(auth)
export const saveProfile = name => auth.currentUser && updateProfile(auth.currentUser, { displayName: name })

function decode(snapshot) {
  if (!snapshot.exists()) return null
  const data = snapshot.data()
  if (data.kind === 'offline' || !kinds.includes(data.kind) || snapshot.id !== recordKey(data.kind, data.id)) return null
  try { return { ...data, key: snapshot.id, payload: data.deleted ? null : JSON.parse(data.payload) } }
  catch { return null }
}
export function watchRemote(uid, onRecords, onError) {
  let lastSeen = new Map()
  return onSnapshot(records(uid), { includeMetadataChanges: true }, snapshot => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
    const incoming = snapshot.docs.map(decode).filter(Boolean)
    const latest = new Map(incoming.map(row => [row.key, row]))
    const removed = [...lastSeen.values()].filter(row => !latest.has(row.key))
    lastSeen = latest
    onRecords(incoming, removed)
  }, onError)
}
function envelope(record, revision) {
  return { kind: record.kind, id: record.id, version: record.version, revision, deleted: record.payload === null, payload: serialize(record.payload) }
}
function nativeImage(photo) {
  const file = validateImage(photo)
  return { name: file.name, type: file.type, size: file.size, content: Bytes.fromUint8Array(file.bytes) }
}
function decodeImage(snapshot) {
  if (!snapshot.exists()) throw new Error('This image is unavailable.')
  const { name, content, type, size, version } = snapshot.data()
  const photo = validateImage({ id: snapshot.id, name, type, size, bytes: content?.toUint8Array() })
  return { ...photo, version }
}
export async function fetchImage(uid, id) {
  if (!imageId.test(id)) throw new Error('The image identifier is invalid.')
  return decodeImage(await getDocFromServer(doc(images(uid), id)))
}

async function writeImage(tx, uid, record, photo) {
  const imageRef = doc(images(uid), record.id)
  const quotaRef = usageDoc(uid)
  const [image, quota] = await Promise.all([tx.get(imageRef), tx.get(quotaRef)])
  if (!image.exists() && record.payload === null) return
  const previous = image.data()?.size ?? 0
  const next = photo?.size ?? 0
  const usage = quota.data() ?? { bytes: 0, count: 0, revision: 0 }
  const changed = {
    bytes: usage.bytes + next - previous,
    count: usage.count + Number(next > 0) - Number(previous > 0),
    revision: usage.revision + 1,
    imageId: record.id,
  }
  // Allow removals even if data created by an earlier release exceeded the application limit.
  if (photo) enforceImageUsage(changed)
  if (photo) tx.set(imageRef, { ...nativeImage(photo), version: record.version })
  else tx.delete(imageRef)
  tx.set(quotaRef, changed)
}
export async function pushRecord(uid, record, photo) {
  const ref = doc(records(uid), record.key)
  return runTransaction(db, async tx => {
    const current = decode(await tx.get(ref))
    if (current?.version === record.version) return { revision: current.revision }
    if ((current?.revision ?? 0) !== record.revision) return { conflict: current }
    if (record.kind === 'media') {
      if (record.payload && (!photo?.bytes || photo.version !== record.version)) throw new Error('The local image is unavailable. Add the image again to upload it.')
      await writeImage(tx, uid, record, record.payload ? photo : null)
    }
    const revision = record.revision + 1
    tx.set(ref, envelope(record, revision))
    return { revision }
  })
}
export async function createShare(uid, value) {
  const ref = doc(shares())
  const files = Object.values(value.media)
  if (files.length > shareImageLimit) throw new Error('A shared link can include up to four uploaded images.')
  const meta = Object.fromEntries(files.map(photo => [photo.id, imageMetadata(photo)]))
  const payload = serialize({ ...value, media: meta })
  await runTransaction(db, async tx => {
    tx.set(ref, { owner: uid, payload, imageIds: files.map(photo => photo.id), created: Date.now() })
    for (const file of files) tx.set(sharedImage(ref.id, file.id), nativeImage(file))
  })
  return ref.id
}
export async function readShare(id) {
  if (!/^[a-zA-Z0-9]{20}$/.test(id)) throw new Error('This share link is invalid.')
  const snapshot = await getDocFromServer(doc(shares(), id))
  if (!snapshot.exists()) throw new Error('This shared routine is unavailable.')
  return JSON.parse(snapshot.data().payload)
}
export async function fetchSharedImage(share, id) {
  if (!/^[a-zA-Z0-9]{20}$/.test(share) || !imageId.test(id)) throw new Error('The shared image link is invalid.')
  return decodeImage(await getDocFromServer(sharedImage(share, id)))
}
export async function myShares(uid) {
  const snapshot = await getDocsFromServer(query(shares(), where('owner', '==', uid)))
  return snapshot.docs.map(record => ({ id: record.id, name: JSON.parse(record.data().payload).routine.name, created: record.data().created }))
}
export async function revokeShare(id) {
  const ref = doc(shares(), id)
  await runTransaction(db, async tx => {
    const current = await tx.get(ref)
    if (!current.exists()) return
    for (const image of current.data().imageIds ?? []) tx.delete(sharedImage(id, image))
    tx.delete(ref)
  })
}

export async function reauthenticate(password) {
  const user = auth.currentUser
  if (user.providerData.some(provider => provider.providerId === 'password')) {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password))
  } else await reauthenticateWithPopup(user, google())
  return user
}
export async function eraseAccount(user) {
  for (;;) {
    const page = await getDocsFromServer(query(images(user.uid), limit(20)))
    if (page.empty) break
    for (const image of page.docs) {
      const ref = doc(records(user.uid), recordKey('media', image.id))
      await runTransaction(db, async tx => {
        const previous = decode(await tx.get(ref))
        const record = { kind: 'media', id: image.id, version: crypto.randomUUID(), payload: null }
        await writeImage(tx, user.uid, record, null)
        tx.set(ref, envelope(record, (previous?.revision ?? 0) + 1))
      })
    }
  }
  for (;;) {
    const page = await getDocsFromServer(query(shares(), where('owner', '==', user.uid), limit(100)))
    if (page.empty) break
    for (const entry of page.docs) await revokeShare(entry.id)
  }
  for (;;) {
    const page = await getDocsFromServer(query(records(user.uid), limit(200)))
    if (page.empty) break
    const batch = writeBatch(db)
    for (const entry of page.docs) batch.delete(entry.ref)
    await batch.commit()
  }
  const cleanup = writeBatch(db)
  cleanup.delete(usageDoc(user.uid))
  await cleanup.commit()
  await deleteUser(user)
}
