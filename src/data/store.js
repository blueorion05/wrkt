import { openDB } from 'idb'
import { enforceImageUsage, imageMetadata, imageUsage, legacyImage, validateImage } from './media.js'

export const GUEST = 'guest'
export const kinds = ['routine', 'exercise', 'active', 'history', 'plan', 'measurement', 'media', 'prefs', 'offline']
export const emptyData = () => Object.fromEntries(kinds.map(kind => [kind, []]))
export const recordKey = (kind, id) => `${kind}_${id}`
const getKey = (scope, key) => [scope, key]

export const sizeLimit = 700000
export function serialize(payload) {
  const json = JSON.stringify(payload)
  if (new TextEncoder().encode(json).length > sizeLimit) throw new Error('This record is too large. Split the routine or reduce its notes and illustrations.')
  return json
}

export function createStore(name = 'wrkt-private-v1') {
  let database
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null
  channel?.unref?.()
  const subscribers = new Set()
  const connect = () => database ??= openDB(name, 2, {
    upgrade(db, previous) {
      if (previous < 1) db.createObjectStore('records', { keyPath: ['scope', 'key'] }).createIndex('scope', 'scope')
      if (previous < 2) db.createObjectStore('images', { keyPath: ['scope', 'id'] }).createIndex('scope', 'scope')
    },
    terminated() { database = undefined },
  }).catch(error => { database = undefined; throw error })
  const notify = scope => subscribers.forEach(subscriber => subscriber(scope))
  if (channel) channel.onmessage = event => notify(event.data)
  const emit = scope => { notify(scope); channel?.postMessage(scope) }
  const writeTransaction = db => db.transaction(['records', 'images'], 'readwrite', { durability: 'strict' })
  const recordsIn = tx => tx.objectStore('records')
  const imagesIn = tx => tx.objectStore('images')
  async function saveImage(tx, scope, photo, version) {
    await imagesIn(tx).put({ scope, id: photo.id, version, bytes: photo.bytes })
  }
  async function installRemote(tx, scope, remote) {
    const row = { ...remote, scope, dirty: false, conflict: null }
    if (row.kind === 'media') {
      if (row.payload?.src) {
        const photo = legacyImage(row.payload)
        row.payload = imageMetadata(photo)
        row.version = crypto.randomUUID()
        row.dirty = scope !== GUEST
        await saveImage(tx, scope, photo, row.version)
      } else {
        const cached = await imagesIn(tx).get([scope, row.id])
        if (cached && cached.version !== row.version) await imagesIn(tx).delete([scope, row.id])
      }
    }
    await recordsIn(tx).put(row)
  }
  async function list(scope) {
    const db = await connect()
    const rows = await db.getAllFromIndex('records', 'scope', scope)
    const legacy = rows.filter(row => row.kind === 'media' && row.payload?.src)
    if (!legacy.length) return rows
    const tx = writeTransaction(db)
    try {
      for (const row of legacy) {
        const current = await recordsIn(tx).get(getKey(scope, row.key))
        if (current?.payload?.src) await installRemote(tx, scope, current)
      }
      await tx.done
    } catch (error) {
      try { tx.abort() } catch { /* The transaction may have closed. */ }
      await tx.done.catch(() => {})
      throw error
    }
    return db.getAllFromIndex('records', 'scope', scope)
  }

  async function local(scope, edits) {
    const db = await connect()
    const tx = writeTransaction(db)
    const rows = recordsIn(tx)
    let changed = false
    let addedImages = false
    try {
      for (const { kind, id, update } of edits) {
        const key = recordKey(kind, id)
        const old = await rows.get(getKey(scope, key))
        const before = old?.payload ?? null
        const payload = typeof update === 'function' ? update(before) : update
        if (payload === before || payload === undefined) continue
        const version = crypto.randomUUID()
        let value = payload
        if (kind === 'media') {
          if (payload === null) await imagesIn(tx).delete([scope, id])
          else {
            const photo = validateImage(payload)
            if (photo.id !== id) throw new Error('The image identifier is invalid.')
            await saveImage(tx, scope, photo, version)
            value = imageMetadata(photo)
            addedImages = true
          }
        }
        serialize(value)
        const deviceOnly = scope === GUEST || kind === 'offline'
        if (deviceOnly && value === null) await rows.delete(getKey(scope, key))
        else await rows.put({
          scope, key, kind, id, payload: value, revision: old?.revision ?? 0, version,
          dirty: !deviceOnly, conflict: old?.conflict ?? null,
        })
        changed = true
      }
      if (addedImages) {
        const entries = await rows.index('scope').getAll(scope)
        enforceImageUsage(imageUsage(entries.filter(row => row.kind === 'media').map(row => row.payload)))
      }
    } catch (error) {
      try { tx.abort() } catch { /* IndexedDB may already have aborted the transaction. */ }
      await tx.done.catch(() => {})
      throw error
    }
    await tx.done
    if (changed) emit(scope)
    return changed
  }

  async function receive(scope, incoming, removed = []) {
    const tx = writeTransaction(await connect())
    const rows = recordsIn(tx)
    let changed = false
    for (const remote of removed) {
      const previous = await rows.get(getKey(scope, remote.key))
      if (previous && previous.revision <= remote.revision) {
        await rows.delete(getKey(scope, remote.key))
        if (previous.kind === 'media') await imagesIn(tx).delete([scope, previous.id])
        changed = true
      }
    }
    for (const remote of incoming) {
      const previous = await rows.get(getKey(scope, remote.key))
      if (previous && previous.revision >= remote.revision) continue
      if (previous?.conflict && previous.conflict.revision > remote.revision) continue
      if (remote.kind === 'history' && remote.payload === null) {
        await installRemote(tx, scope, remote)
      } else if (remote.kind === 'history' && previous?.dirty && previous.payload === null) {
        await rows.put({ ...previous, revision: remote.revision, conflict: null })
      } else if (previous?.dirty && previous.version !== remote.version) {
        const samePayload = (remote.kind !== 'media' || remote.payload === null) && JSON.stringify(previous.payload) === JSON.stringify(remote.payload)
        if (!samePayload) {
          await rows.put({ ...previous, conflict: remote })
        } else await installRemote(tx, scope, remote)
      } else await installRemote(tx, scope, remote)
      changed = true
    }
    await tx.done
    if (changed) notify(scope)
  }

  async function acknowledge(scope, sent, revision) {
    const tx = (await connect()).transaction('records', 'readwrite')
    const current = await tx.store.get(getKey(scope, sent.key))
    if (current && current.revision < revision) await tx.store.put({
      ...current, revision, dirty: current.version !== sent.version,
      conflict: current.conflict?.revision > revision ? current.conflict : null,
    })
    await tx.done
    notify(scope)
  }
  async function resolve(scope, key, keepLocal) {
    const tx = writeTransaction(await connect())
    const rows = recordsIn(tx)
    const record = await rows.get(getKey(scope, key))
    if (record?.conflict) {
      const incoming = record.conflict
      if (keepLocal) await rows.put({ ...record, revision: incoming.revision, conflict: null, dirty: true })
      else await installRemote(tx, scope, incoming)
    }
    await tx.done
    emit(scope)
  }
  async function migrate(scope) {
    if (scope === GUEST) return
    await list(GUEST)
    const tx = writeTransaction(await connect())
    const rows = recordsIn(tx)
    const guests = await rows.index('scope').getAll(GUEST)
    for (const record of guests) {
      if (record.kind === 'offline') continue
      const previous = await rows.get(getKey(scope, record.key))
      if (previous) continue
      await rows.put({ ...record, scope, dirty: true })
      if (record.kind === 'media') {
        const cached = await imagesIn(tx).get([GUEST, record.id])
        if (cached) await imagesIn(tx).put({ ...cached, scope })
      }
    }
    await tx.done
    emit(scope)
  }
  async function clear(scope) {
    const tx = writeTransaction(await connect())
    const rows = recordsIn(tx)
    for (const key of await rows.index('scope').getAllKeys(scope)) await rows.delete(key)
    for (const key of await imagesIn(tx).index('scope').getAllKeys(scope)) await imagesIn(tx).delete(key)
    await tx.done
    emit(scope)
  }
  async function getImage(scope, id) {
    const tx = (await connect()).transaction(['records', 'images'])
    const row = await recordsIn(tx).get(getKey(scope, recordKey('media', id)))
    if (!row?.payload) return null
    const cached = await imagesIn(tx).get([scope, id])
    return { ...row.payload, version: row.version, bytes: cached?.version === row.version ? cached.bytes : null }
  }
  async function cacheImage(scope, value) {
    const photo = validateImage(value)
    const tx = writeTransaction(await connect())
    const row = await recordsIn(tx).get(getKey(scope, recordKey('media', photo.id)))
    const matches = row?.payload && row.version === value.version && row.payload.size === photo.size && row.payload.type === photo.type
    if (matches) await saveImage(tx, scope, photo, value.version)
    await tx.done
    return Boolean(matches)
  }
  return {
    list, local, receive, acknowledge, resolve, migrate, clear, getImage, cacheImage,
    subscribe(listener) { subscribers.add(listener); return () => subscribers.delete(listener) },
    async close() { channel?.close(); (await connect()).close() },
  }
}
export const store = createStore()

export function materialize(records) {
  const data = emptyData()
  for (const record of records) if (record.payload !== null && kinds.includes(record.kind)) data[record.kind].push(record.payload)
  data.history.sort((a, b) => b.startedAt - a.startedAt)
  return data
}
