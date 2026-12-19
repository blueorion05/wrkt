import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { auth, fetchImage, watchRemote, pushRecord } from './firebase.js'
import { emptyData, GUEST, materialize, store } from './store.js'
import { defaults } from '../core/model.js'
import { flushRecords } from './sync.js'

const Context = createContext(null)
export const useData = () => useContext(Context)
export const useOnline = () => {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const check = () => setOnline(navigator.onLine)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => { window.removeEventListener('online', check); window.removeEventListener('offline', check) }
  }, [])
  return online
}
export function DataProvider({ children }) {
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(!auth)
  const [device, setDevice] = useState({ scope: null, records: [] })
  const [guestCount, setGuestCount] = useState(0)
  const [localError, setLocalError] = useState('')
  const [cloudError, setCloudError] = useState('')
  const [verified, setVerified] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [retry, setRetry] = useState(0)
  const imageRequests = useRef(new Map())
  const online = useOnline()
  const scope = user ? `user:${user.uid}` : GUEST

  useEffect(() => auth ? onAuthStateChanged(auth, value => { setUser(value); setAuthReady(true) }) : undefined, [])
  useEffect(() => {
    let alive = true
    let latest = 0
    function refresh(changed) {
      if (changed && changed !== scope && changed !== GUEST) return
      const run = ++latest
      Promise.all([store.list(scope), store.list(GUEST)]).then(([records, guest]) => {
        if (!alive || latest !== run) return
        setDevice({ scope, records })
        const existing = new Set(records.map(record => record.key))
        setGuestCount(guest.filter(record => record.payload && !['prefs', 'offline'].includes(record.kind) && !existing.has(record.key)).length)
        setLocalError('')
      }).catch(error => { if (alive) setLocalError(error.message) })
    }
    const unsubscribe = store.subscribe(refresh)
    refresh()
    return () => { alive = false; unsubscribe() }
  }, [scope, retry])

  useEffect(() => {
    setVerified(false)
    setCloudError('')
    if (!user || !online || deleting) return
    let alive = true
    let running = false
    let scheduled = 0
    let delay = 1500
    const report = error => { if (alive) setCloudError(error.message || 'Cloud sync did not complete.') }
    const queue = () => {
      clearTimeout(scheduled)
      if (alive) scheduled = setTimeout(flush, 550)
    }
    async function flush() {
      if (!alive || running) return
      running = true
      try {
        await flushRecords(store, scope, user.uid, pushRecord, () => alive)
        delay = 1500
        if (alive) setCloudError('')
      } catch (error) {
        report(error)
        delay = Math.min(delay * 2, 60000)
      }
      finally {
        running = false
        if (alive) {
          const latest = await store.list(scope).catch(() => [])
          if (alive && latest.some(record => record.dirty && !record.conflict)) {
            clearTimeout(scheduled)
            scheduled = setTimeout(flush, delay)
          }
        }
      }
    }
    const unsub = store.subscribe(changed => { if (changed === scope) queue() })
    const unwatch = watchRemote(user.uid, (incoming, removed) => {
      if (alive) store.receive(scope, incoming, removed).then(() => { if (alive) { setVerified(true); queue() } }).catch(report)
    }, report)
    queue()
    return () => { alive = false; clearTimeout(scheduled); unsub(); unwatch() }
  }, [scope, user, online, deleting, retry])

  const records = device.scope === scope ? device.records : []
  const data = useMemo(() => records.length ? materialize(records) : emptyData(), [records])
  const imageVersions = useMemo(() => new Map(records.filter(record => record.kind === 'media' && record.payload).map(record => [record.id, record.version])), [records])
  const prefs = { ...defaults, ...data.prefs[0], sounds: { ...defaults.sounds, ...data.prefs[0]?.sounds } }
  const conflicts = records.filter(record => record.conflict)
  const pending = records.filter(record => record.dirty).length
  const sync = !user ? (online ? 'Saved on this device' : 'Offline · saved on this device') :
    !online ? 'Offline · changes stay on this device' : conflicts.length ? 'Sync conflict' : cloudError ? 'Sync needs attention' : pending ? 'Changes pending sync' : verified ? 'Synced to your account' : 'Connecting to your account'
  const put = useCallback((kind, value) => store.local(scope, [{ kind, id: value.id, update: value }]), [scope])
  const remove = useCallback((kind, id) => store.local(scope, [{ kind, id, update: null }]), [scope])
  const batch = useCallback(edits => store.local(scope, edits), [scope])
  const savePrefs = useCallback(patch => store.local(scope, [{ kind: 'prefs', id: 'settings', update: old => ({ ...defaults, ...old, ...patch, id: 'settings' }) }]), [scope])
  const getImage = useCallback(async id => {
    const local = await store.getImage(scope, id)
    if (local?.bytes) return local
    if (!local) throw new Error('This image was removed or has not synced to this device.')
    if (!user || !online) throw new Error('This image is not cached on this device.')
    const key = `${scope}:${id}:${local.version}`
    const requests = imageRequests.current
    if (!requests.has(key)) {
      requests.set(key, fetchImage(user.uid, id).then(async photo => {
        if (!await store.cacheImage(scope, photo)) throw new Error('This image changed during download. Try again.')
        return photo
      }).finally(() => requests.delete(key)))
    }
    return requests.get(key)
  }, [scope, user, online])
  return <Context.Provider value={{
    data, prefs, user, authReady, ready: authReady && device.scope === scope, scope, online, deleting, setDeleting,
    accountLoading: Boolean(user && online && !verified && !cloudError),
    localError, cloudError, sync, pending, conflicts, guestCount, put, remove, batch, savePrefs, getImage, imageVersions,
    retrySync: () => setRetry(value => value + 1),
    migrate: () => store.migrate(scope), clearLocal: () => store.clear(scope), resolve: (key, local) => store.resolve(scope, key, local),
  }}>{children}</Context.Provider>
}
