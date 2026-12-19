import { id, newSection, parse, routineSchema } from './model.js'
import { clock, idle, isClock, timeUsed } from './timer.js'

export { remaining } from './timer.js'

export function flatten(routine) {
  const steps = []
  for (const section of routine.sections) {
    for (let round = 1; round <= section.rounds; round++) {
      for (const [activityIndex, activity] of section.activities.entries()) {
        for (const [setIndex, target] of activity.sets.entries()) {
          steps.push({
            key: `${section.id}:${round}:${activity.id}:${target.id}`,
            sectionId: section.id, section: section.name, sectionNotes: section.notes, round, rounds: section.rounds,
            activityId: activity.id, occurrence: `${round}:${activity.id}`, exercise: activity.exercise, mode: activity.mode,
            target, set: setIndex + 1, total: activity.sets.length, tempo: activity.tempo, notes: activity.notes,
            rest: setIndex < activity.sets.length - 1 ? activity.restSet
              : activityIndex < section.activities.length - 1 ? activity.restAfter
                : round < section.rounds ? section.restRound : section.restAfter,
          })
        }
      }
    }
  }
  return steps
}

export function startSession(routine, now, { mode = 'guided', automaticRest = true, automaticAdvance = true, plan = null, date = '' } = {}) {
  const snapshot = parse(routineSchema, routine)
  if (!flatten(snapshot).length) throw new Error('Add an exercise before starting this workout.')
  return {
    id: id(), routineId: routine.id, snapshot, additions: null, startedAt: now, endedAt: null, date, plan,
    mode, automaticRest, automaticAdvance, pausedAt: null, pausedMs: 0, results: {}, replacements: {}, timer: idle(now),
    activeMs: 0, restMs: 0, undo: null, event: null, rating: { effort: null, difficulty: null, notes: '' },
  }
}

function sessionRoutine(session) {
  const base = session.workout ?? session.snapshot
  if (!session.additions) return base
  return { ...base, sections: [...base.sections.filter(section => section.id !== session.additions.id), session.additions] }
}
export function sessionSteps(session) {
  return flatten(sessionRoutine(session)).map(step => ({
    ...step, exercise: session.replacements[step.key] ?? session.replacements[step.occurrence] ?? step.exercise,
  }))
}
export const pendingSteps = session => sessionSteps(session).filter(step => !session.results[step.key])
export const currentStep = session => pendingSteps(session)[0]
const signal = (session, ...types) => ({ serial: (session.event?.serial ?? 0) + 1, types })

function closePhase(session, now) {
  const used = timeUsed(session.timer, now)
  return {
    ...session,
    activeMs: session.activeMs + (['ready', 'exercise'].includes(session.timer.kind) ? used : 0),
    restMs: session.restMs + (session.timer.kind === 'rest' ? used : 0),
    timer: idle(now),
  }
}
const undoPoint = (session, keys) => ({
  keys, timer: session.timer, activeMs: session.activeMs, restMs: session.restMs,
})
const actualTarget = step => {
  const { id: _id, ...actual } = step.target
  return actual
}
const overrideActual = (base, patch = {}) => {
  const next = { ...base }
  for (const key of ['reps', 'seconds', 'weight', 'distance']) {
    const value = patch[key]
    if (value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10000000)) next[key] = value
  }
  return next
}

function complete(session, step, now, automatic = false, actual, skipped = []) {
  const before = undoPoint(session, skipped.length ? skipped.map(entry => entry.key) : [step.key])
  const state = closePhase(session, now)
  const results = { ...state.results }
  const used = Math.max(0, state.activeMs - Object.values(session.results).reduce((sum, result) => sum + result.activeMs, 0))
  if (skipped.length) {
    for (const entry of skipped) results[entry.key] = { status: 'skipped', at: now, actual: null, activeMs: entry.key === step.key ? used : 0 }
  } else {
    const target = actualTarget(step)
    if (!automatic && step.mode === 'duration') {
      target.seconds = session.timer.kind === 'exercise' ? Math.round(timeUsed(session.timer, now) / 1000) : Math.round(used / 1000)
    }
    results[step.key] = {
      status: 'done', at: now, actual: overrideActual(target, actual), activeMs: used,
    }
  }
  const pending = pendingSteps({ ...state, results })
  const hasPending = pending.length > 0
  const types = skipped.length ? [] : [automatic ? 'timer' : 'set']
  if (!pending.some(next => next.sectionId === step.sectionId) && !skipped.length) types.push('section')
  let timer = hasPending ? idle(now) : { kind: 'review', since: now }
  if (hasPending && step.rest > 0 && !skipped.length) {
    timer = session.automaticRest ? clock('rest', now, step.rest * 1000, step.key) : { kind: 'rest-offer', since: now, duration: step.rest * 1000, stepKey: step.key }
    if (session.automaticRest) types.push('restStart')
  }
  return { ...state, results, timer, undo: before, event: signal(session, ...types) }
}

export function recover(session, now) {
  if (session.endedAt !== null || session.pausedAt !== null || !isClock(session.timer) || now < session.timer.until) return session
  const { kind, until, stepKey } = session.timer
  if (kind === 'rest') return {
    ...closePhase(session, until),
    timer: session.automaticAdvance === false ? { kind: 'rest-done', since: now, stepKey } : idle(now),
    event: signal(session, 'restEnd'),
  }
  const step = pendingSteps(session).find(entry => entry.key === stepKey)
  if (!step) return closePhase(session, until)
  const completed = complete(session, step, until, true)
  return recover(completed, now)
}

export function transition(session, action, now) {
  const state = recover(session, now)
  if (state.endedAt !== null) return state
  const { timer, pausedAt } = state
  const current = currentStep(state)
  const clockNow = pausedAt ?? now
  switch (action.type) {
    case 'mode':
      return ['guided', 'checklist'].includes(action.mode) ? { ...state, mode: action.mode } : state
    case 'automaticRest':
      return { ...state, automaticRest: Boolean(action.value) }
    case 'automaticAdvance':
      return { ...state, automaticAdvance: Boolean(action.value) }
    case 'pause':
      return pausedAt !== null || timer.kind === 'review' ? state : { ...state, pausedAt: now }
    case 'resume': {
      if (pausedAt === null) return state
      const elapsed = Math.max(0, now - pausedAt)
      const resumed = { ...timer, since: timer.since + elapsed }
      if (isClock(timer)) resumed.until += elapsed
      return { ...state, timer: resumed, pausedAt: null, pausedMs: state.pausedMs + elapsed }
    }
    case 'start': {
      if (pausedAt !== null || timer.kind !== 'ready') return state
      const step = pendingSteps(state).find(entry => entry.key === action.key)
      return step?.mode === 'duration' ? { ...closePhase(state, now), timer: clock('exercise', now, step.target.seconds * 1000, step.key) } : state
    }
    case 'complete': {
      if (pausedAt !== null || !['ready', 'exercise'].includes(timer.kind)) return state
      const step = pendingSteps(state).find(entry => entry.key === action.key)
      if (!step || (timer.kind === 'exercise' && timer.stepKey !== step.key)) return state
      return complete(state, step, now, false, action.actual)
    }
    case 'startRest':
      if (pausedAt !== null || timer.kind !== 'rest-offer') return state
      return { ...state, timer: clock('rest', now, timer.duration, timer.stepKey), event: signal(state, 'restStart') }
    case 'skipRest':
      return ['rest', 'rest-offer'].includes(timer.kind) ? { ...closePhase(state, clockNow), event: signal(state, 'restEnd') } : state
    case 'continue':
      return timer.kind === 'rest-done' && pausedAt === null ? { ...state, timer: idle(now), event: signal(state, 'next') } : state
    case 'adjust':
      if (timer.kind !== 'rest' || !Number.isFinite(action.seconds)) return state
      return recover({ ...state, timer: { ...timer, until: Math.max(clockNow, Math.min(clockNow + 3600000, timer.until + action.seconds * 1000)) } }, now)
    case 'restart':
      if (!isClock(timer)) return state
      return { ...closePhase(state, clockNow), timer: clock(timer.kind, clockNow, timer.duration, timer.stepKey) }
    case 'undo': {
      if (!state.undo) return state
      const previous = state.undo
      const restored = previous.timer.kind === 'exercise'
        ? clock('exercise', clockNow, previous.timer.duration, previous.timer.stepKey)
        : idle(clockNow)
      const results = previous.keys ? { ...state.results } : previous.results
      for (const key of previous.keys ?? []) delete results[key]
      return { ...state, results, activeMs: previous.activeMs, restMs: previous.restMs, timer: restored, undo: null, event: signal(state) }
    }
    case 'skip': {
      if (pausedAt !== null || !current || current.key !== action.key || !['ready', 'exercise'].includes(timer.kind) ||
        (timer.kind === 'exercise' && timer.stepKey !== current.key)) return state
      return complete(state, current, now, false, null, pendingSteps(state).filter(entry => entry.occurrence === current.occurrence))
    }
    case 'replace': {
      if (!current || current.key !== action.key || timer.kind !== 'ready' || pausedAt !== null) return state
      const changes = pendingSteps(state).filter(entry => entry.occurrence === current.occurrence)
        .map(entry => [entry.key, action.exercise])
      return { ...state, replacements: { ...state.replacements, ...Object.fromEntries(changes) } }
    }
    case 'add': {
      const sectionId = `added-${state.id}`
      const existing = state.additions ?? state.workout?.sections.find(section => section.id === sectionId)
      const extra = existing ?? { ...newSection('Added during workout'), id: sectionId }
      const additions = { ...extra, activities: [...extra.activities, action.activity] }
      const updated = { ...state, additions }
      parse(routineSchema, sessionRoutine(updated))
      return { ...updated, timer: timer.kind === 'review' ? idle(now) : timer }
    }
    case 'actual': {
      const result = state.results[action.key]
      if (result?.status !== 'done') return state
      return { ...state, results: { ...state.results, [action.key]: { ...result, actual: overrideActual(result.actual, action.actual) } } }
    }
    case 'finish':
      return { ...closePhase(state, clockNow), endedAt: now, pausedAt: null, timer: { kind: 'review', since: now }, event: signal(state, 'finish'), undo: null }
    default:
      return state
  }
}

export function summary(session) {
  const steps = sessionSteps(session)
  const done = steps.filter(step => session.results[step.key]?.status === 'done')
  const exercises = new Set(done.map(step => step.occurrence)).size
  return {
    sets: done.length, exercises, total: steps.length, percent: steps.length ? Math.round(done.length / steps.length * 100) : 0,
    activeMs: session.activeMs, restMs: session.restMs, elapsed: Math.max(0, (session.endedAt ?? session.startedAt) - session.startedAt),
  }
}

export function applySessionChanges(session, routine = session.snapshot) {
  const workout = sessionRoutine(session)
  const replacements = new Map()
  for (const step of flatten(workout)) {
    const exercise = session.replacements[step.key] ?? session.replacements[step.occurrence]
    if (exercise) replacements.set(step.activityId, exercise)
  }
  const extra = workout.sections.filter(section => section.id === `added-${session.id}`)
  return {
    ...routine,
    sections: [...routine.sections, ...extra].map(section => ({
      ...section, activities: section.activities.map(activity => ({
        ...activity, exercise: replacements.get(activity.id) ?? activity.exercise,
      })),
    })),
  }
}
