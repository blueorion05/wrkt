import { z } from 'zod'
import { measurementText, metricLimits, normalizedTarget, primaryMetric } from './measurements.js'

export const id = () => crypto.randomUUID()
export const modes = { reps: 'Repetitions', duration: 'Duration', distance: 'Distance', manual: 'Manual' }
export const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const soundLabels = { set: 'Set complete', timer: 'Exercise timer complete', restStart: 'Rest started', countdown: 'Countdown', restEnd: 'Rest complete', section: 'Section complete', finish: 'Workout complete' }
export const defaults = {
  name: '', theme: 'system', guides: true, mode: 'guided', automaticRest: true, automaticAdvance: true,
  unitSystem: 'metric', volume: 0.35, muted: false, voice: false, vibrate: false,
  reminders: false, sounds: Object.fromEntries(Object.keys(soundLabels).map(key => [key, true])),
}

const text = (limit) => z.string().trim().max(limit)
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const rest = z.number().int().min(0).max(3600)
const metric = max => z.number().finite().min(0).max(max).nullable()
const mediaRef = z.string().regex(/^(?:[a-zA-Z0-9_-]{1,100}|\/media\/[a-z0-9-]+\.(?:png|webp|jpg))$/)
const imageList = z.array(mediaRef).max(8)
const target = z.object({
  id: key, reps: metric(metricLimits.reps), seconds: metric(metricLimits.seconds), weight: metric(metricLimits.weight), weightUnit: z.enum(['kg', 'lb']),
  distance: metric(metricLimits.distance), distanceUnit: z.enum(['m', 'km', 'mi', 'ft']),
  resistance: text(80), side: z.enum(['', 'left', 'right', 'both']), sideBasis: z.literal('combined').optional(),
  extraMetrics: z.array(z.enum(['reps', 'seconds', 'distance'])).max(3).optional(),
}).superRefine(({ reps, seconds }, ctx) => {
  if (reps !== null && !Number.isInteger(reps)) ctx.addIssue({ code: 'custom', message: 'Use a whole number of repetitions.' })
  if (seconds !== null && !Number.isInteger(seconds)) ctx.addIssue({ code: 'custom', message: 'Use whole seconds.' })
})
export const exerciseSchema = z.object({
  id: key, name: text(100).min(1, 'Enter an exercise name.'), description: text(600),
  instructions: z.array(text(360)).max(20), category: text(65), muscles: z.array(text(50)).max(15),
  equipment: z.array(text(50)).max(15), difficulty: z.enum(['', 'Beginner', 'Intermediate', 'Advanced']),
  images: imageList, alternatives: z.array(text(100)).max(15),
})
export const activitySchema = z.object({
  id: key, exercise: exerciseSchema, mode: z.enum(['reps', 'duration', 'distance', 'manual']),
  sets: z.array(target).min(1).max(100), restSet: rest, restAfter: rest, tempo: text(80), notes: text(600),
}).superRefine((value, ctx) => {
  const field = primaryMetric[value.mode]
  if (field && value.sets.some(set => !(set[field] > 0))) {
    ctx.addIssue({ code: 'custom', message: `${value.exercise.name}: enter a positive ${modes[value.mode].toLowerCase()} target for each set.` })
  }
}).transform(value => ({ ...value, sets: value.sets.map(set => normalizedTarget(value.mode, set)) }))
export const sectionSchema = z.object({
  id: key, name: text(100).min(1, 'Enter a section name.'), notes: text(600),
  rounds: z.number().int().min(1).max(30), restRound: rest, restAfter: rest, activities: z.array(activitySchema).max(100),
})
export function safeMusic(value, provider = 'Custom') {
  if (!value || value.length > 2000) return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return ''
    if (provider === 'Spotify' && url.hostname !== 'open.spotify.com') return ''
    if (provider === 'Apple Music' && url.hostname !== 'music.apple.com') return ''
    return url.href
  } catch {
    return ''
  }
}
export const routineSchema = z.object({
  id: key, name: text(100).min(1, 'Enter a routine name.'), description: text(600), cover: mediaRef.or(z.literal('')),
  sections: z.array(sectionSchema), archived: z.boolean(), days: z.array(z.number().int().min(0).max(6)).max(7),
  music: z.object({ provider: z.enum(['Spotify', 'Apple Music', 'Custom']), url: text(2000) }),
  source: key.optional(),
}).superRefine((value, ctx) => {
  if (new TextEncoder().encode(JSON.stringify(value)).length > 300000) {
    ctx.addIssue({ code: 'custom', message: 'This routine is too large. Split it or shorten the instructions and notes.' })
  }
  if (value.music.url && !safeMusic(value.music.url, value.music.provider)) {
    ctx.addIssue({ code: 'custom', message: 'Enter a valid HTTPS music link for the selected provider.' })
  }
  const count = value.sections.reduce((sum, section) => sum + section.rounds * section.activities.reduce((n, entry) => n + entry.sets.length, 0), 0)
  if (count > 800) ctx.addIssue({ code: 'custom', message: 'A workout can contain up to 800 individual activities.' })
  const sections = value.sections.map(section => section.id)
  const activities = value.sections.flatMap(section => section.activities)
  if (new Set(sections).size !== sections.length || new Set(activities.map(entry => entry.id)).size !== activities.length
      || activities.some(entry => new Set(entry.sets.map(set => set.id)).size !== entry.sets.length)) {
    ctx.addIssue({ code: 'custom', message: 'Routine sections, exercises, and sets must have unique identifiers.' })
  }
})
export const scheduleSchema = z.object({
  id: key, routineId: key.or(z.literal('')), date: z.iso.date(), weekday: z.number().int().min(0).max(6).nullable(),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).or(z.literal('')), rest: z.boolean(),
  exceptions: z.record(z.iso.date(), z.enum(['skipped', 'rescheduled'])), until: z.iso.date().optional(), routineDay: z.boolean().optional(),
})
export const measurementSchema = z.object({
  id: key, date: z.iso.date(), type: text(60).min(1, 'Enter a measurement type.'),
  value: z.number().finite().positive().max(100000), unit: z.enum(['kg', 'lb', 'cm', 'in']), notes: text(600),
})
export const newExercise = () => ({ id: id(), name: '', description: '', instructions: [], category: '', muscles: [], equipment: [], difficulty: '', images: [], alternatives: [] })
export const newSet = (mode, system = 'metric') => ({
  id: id(), reps: mode === 'reps' ? 10 : null, seconds: mode === 'duration' ? 30 : null, weight: null,
  weightUnit: system === 'imperial' ? 'lb' : 'kg', distance: mode === 'distance' ? 100 : null,
  distanceUnit: system === 'imperial' ? 'ft' : 'm', resistance: '', side: '', extraMetrics: [],
})
export const newActivity = (exercise = newExercise(), mode = 'reps', system = 'metric') => ({
  id: id(), exercise, mode, sets: [newSet(mode, system)], restSet: 30, restAfter: 30, tempo: '', notes: '',
})
export const newSection = (name = 'Section 1') => ({ id: id(), name, rounds: 1, restRound: 45, restAfter: 30, notes: '', activities: [] })
export const newRoutine = () => ({ id: id(), name: '', description: '', cover: '', archived: false, days: [], music: { provider: 'Spotify', url: '' }, sections: [] })
export function copyRoutine(value, name = value.name) {
  return { ...structuredClone(value), id: id(), name, archived: false, days: [] }
}
export function parse(schema, value) {
  const result = schema.safeParse(value)
  if (!result.success) throw new Error(result.error.issues[0].message)
  return result.data
}
export const workoutCount = routine => routine.sections.reduce((total, section) => total + section.activities.length, 0)
export const durationEstimate = routine => routine.sections.filter(section => section.activities.length)
  .reduce((total, section, index, sections) => total + section.rounds * section.activities.reduce((sum, entry, activityIndex) =>
    sum + (activityIndex < section.activities.length - 1 ? entry.restAfter : 0)
      + entry.sets.reduce((n, set, setIndex) => n + (entry.mode === 'duration' ? set.seconds : entry.mode === 'reps' ? set.reps * 5 : 45)
        + (setIndex ? entry.restSet : 0), 0), 0)
      + (section.rounds - 1) * section.restRound + (index < sections.length - 1 ? section.restAfter : 0), 0)
export const targetText = (step) => {
  const text = measurementText(normalizedTarget(step.mode, step.target), step.mode)
  return step.mode === 'manual' ? ['Manual', text].filter(Boolean).join(' · ') : text
}
