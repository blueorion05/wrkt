import { recordImages } from './media.js'

export async function flushRecords(store, scope, uid, push, active = () => true) {
  const records = await store.list(scope)
  const files = new Set(records.filter(record => record.kind === 'media' && record.payload && record.dirty).map(record => record.id))
  const pending = records.filter(entry => entry.dirty && !entry.conflict)
    .sort((a, b) => Number(b.kind === 'media') - Number(a.kind === 'media'))
  let error
  for (const record of pending) {
    if (!active()) return
    if (recordImages(record.kind, record.payload).some(id => files.has(id))) continue
    try {
      const photo = record.kind === 'media' && record.payload ? await store.getImage(scope, record.id) : null
      if (photo && photo.version !== record.version) continue
      const result = await push(uid, record, photo)
      if (result.conflict) await store.receive(scope, [result.conflict])
      else if (result.revision) {
        await store.acknowledge(scope, record, result.revision)
        if (record.kind === 'media') files.delete(record.id)
      } else throw new Error('The cloud record changed. Reconnect and try again.')
    } catch (problem) {
      error ??= problem
      if (['unavailable', 'deadline-exceeded', 'unauthenticated'].includes(problem.code)) break
    }
  }
  if (error) throw error
}
