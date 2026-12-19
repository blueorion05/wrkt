import { id, parse, routineSchema } from '../core/model.js'
import { imageMetadata, legacyImage, shareImageLimit, staticImage, validateImage } from './media.js'

function mapPhotos(routine, map) {
  return {
    ...routine, cover: map(routine.cover), sections: routine.sections.map(section => ({
      ...section, activities: section.activities.map(activity => ({
        ...activity, exercise: { ...activity.exercise, images: activity.exercise.images.map(map).filter(Boolean) },
      })),
    })),
  }
}
export function sharePayload(routine, photos = [], includePhotos = false) {
  const media = {}
  const clean = mapPhotos(parse(routineSchema, routine), ref => {
    if (!ref || staticImage.test(ref)) return ref
    if (!includePhotos) return ''
    if (!Object.hasOwn(media, ref)) {
      const photo = photos.find(photo => photo.id === ref)
      if (!photo) throw new Error('An uploaded image is unavailable. Try again or share with uploaded images turned off.')
      media[ref] = validateImage(photo)
    }
    return ref
  })
  if (Object.keys(media).length > shareImageLimit) throw new Error('A shared link can include up to four uploaded images.')
  return { version: 2, routine: { ...clean, id: id(), days: [], archived: false }, media }
}
export function importPayload(payload, fetchPhoto) {
  if (![1, 2].includes(payload?.version)) throw new Error('This routine link uses an unsupported format.')
  const media = new Map()
  const routine = mapPhotos(parse(routineSchema, payload.routine), ref => {
    if (!ref || staticImage.test(ref)) return ref
    if (!Object.hasOwn(payload.media ?? {}, ref)) return ''
    if (!media.has(ref)) {
      const file = payload.media[ref]
      const localId = id()
      if (payload.version === 2 && fetchPhoto && !file?.bytes) {
        const meta = imageMetadata(file)
        let pending
        const load = () => pending ??= fetchPhoto(ref).then(photo => validateImage({ ...photo, id: localId })).catch(error => {
          pending = undefined
          throw error
        })
        media.set(ref, { ...meta, id: localId, load })
      } else {
        const source = payload.version === 1 ? legacyImage({ id: ref, src: file }) : validateImage(file)
        media.set(ref, { ...source, id: localId, name: source.name || 'Shared illustration' })
      }
    }
    return media.get(ref).id
  })
  return { routine: { ...routine, id: id(), archived: false, days: [] }, media: [...media.values()] }
}
export function portableLink(payload) {
  const encoded = encodeURIComponent(JSON.stringify(payload))
  if (encoded.length > 18000) throw new Error('This routine is too large for a portable link. Sign in to create a short link.')
  return `${location.origin}${location.pathname}#/import/${encoded}`
}
