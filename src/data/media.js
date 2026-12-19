import { id } from '../core/model.js'

export const imageLimit = 300_000
export const libraryBytes = 30_000_000
export const libraryCount = 200
export const shareImageLimit = 4
export const imageId = /^[a-zA-Z0-9_-]{1,100}$/
export const staticImage = /^\/media\/[a-z0-9-]+\.(?:png|webp|jpg)$/
const jpeg = 'image/jpeg'
const webp = 'image/webp'

export function imageHasType(bytes, type) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes.length > imageLimit) return false
  if (type === jpeg) return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (type !== webp || bytes.length < 16) return false
  return String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
    && ['VP8 ', 'VP8L', 'VP8X'].includes(String.fromCharCode(...bytes.subarray(12, 16)))
}
export function imageMetadata(photo) {
  if (!photo || typeof photo.id !== 'string' || !imageId.test(photo.id) || ![webp, jpeg].includes(photo.type)
      || !Number.isInteger(photo.size) || photo.size < 4 || photo.size > imageLimit
      || typeof photo.name !== 'string' || photo.name.length > 120) {
    throw new Error('The image metadata is invalid.')
  }
  return { id: photo.id, name: photo.name, type: photo.type, size: photo.size }
}
export function validateImage(photo) {
  const meta = imageMetadata(photo)
  if (photo.bytes?.length !== meta.size || !imageHasType(photo.bytes, meta.type)) {
    throw new Error('The image file is invalid or exceeds 300 KB.')
  }
  return { ...meta, bytes: photo.bytes }
}
export function legacyImage(photo) {
  const match = /^data:(image\/jpeg|image\/webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(photo?.src ?? '')
  if (!match || match[2].length > 400_000) throw new Error('The older image could not be read.')
  const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0))
  return validateImage({ id: photo.id, name: photo.name ?? 'Uploaded image', type: match[1], size: bytes.length, bytes })
}
export function imageDataUrl(photo) {
  const { bytes, type } = validateImage(photo)
  let binary = ''
  for (let start = 0; start < bytes.length; start += 16384) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 16384))
  }
  return `data:${type};base64,${btoa(binary)}`
}
export function imageUsage(photos) {
  return photos.reduce((usage, photo) => {
    const size = photo?.size ?? (photo?.src ? Math.ceil(photo.src.length * 0.75) : 0)
    return photo ? { count: usage.count + 1, bytes: usage.bytes + size } : usage
  }, { count: 0, bytes: 0 })
}
export function enforceImageUsage(usage) {
  if (usage.bytes > libraryBytes || usage.count > libraryCount) {
    const error = new Error('Image storage is full. Delete images in Profile to stay within 200 images and 30 MB.')
    error.code = 'wrkt/image-quota'
    throw error
  }
}

const encode = (canvas, type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality))

export async function preparePhoto(file) {
  if (!['image/jpeg', 'image/png', webp].includes(file.type)) throw new Error('Choose a JPEG, PNG, or WebP image.')
  if (file.size > 12_000_000) throw new Error('Choose an original image smaller than 12 MB.')
  let bitmap
  try { bitmap = await createImageBitmap(file) }
  catch { throw new Error('This image could not be opened. Try a different file.') }
  try {
    if (bitmap.width * bitmap.height > 45_000_000) throw new Error('This image has too many pixels. Resize the original and try again.')
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser could not prepare the image.')
    let format = webp
    for (let side = Math.min(1600, Math.max(bitmap.width, bitmap.height)); side > 0; side = side <= 160 ? 0 : Math.max(160, Math.floor(side * 0.76))) {
      const scale = side / Math.max(bitmap.width, bitmap.height)
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const paint = () => {
        if (format === jpeg) {
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, canvas.width, canvas.height)
        }
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      }
      paint()
      for (const quality of [0.84, 0.68, 0.52]) {
        let blob = await encode(canvas, format, quality)
        if (format === webp && blob?.type !== webp) {
          format = jpeg
          paint()
          blob = await encode(canvas, format, quality)
        }
        if (blob?.type === format && blob.size <= imageLimit) {
          return validateImage({
            id: id(), name: file.name.slice(0, 120), type: format, size: blob.size,
            bytes: new Uint8Array(await blob.arrayBuffer()),
          })
        }
      }
    }
    throw new Error('This image could not be compressed to 300 KB. Try a smaller original.')
  } finally {
    bitmap.close()
  }
}

export function routineImages(routine) {
  if (!routine) return []
  return [...new Set([routine.cover, ...(routine.sections ?? []).flatMap(section =>
    section.activities.flatMap(activity => activity.exercise.images))].filter(Boolean))].sort()
}

export function recordImages(kind, payload) {
  if (!payload) return []
  if (kind === 'routine') return routineImages(payload)
  if (kind === 'exercise') return payload.images ?? []
  if (kind !== 'active' && kind !== 'history') return []
  return [...routineImages(payload.snapshot), ...(payload.workout ? routineImages(payload.workout) : []),
    ...(payload.additions?.activities ?? []).flatMap(activity => activity.exercise.images),
    ...Object.values(payload.replacements ?? {}).flatMap(exercise => exercise.images)]
}
