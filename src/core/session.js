import { id, newSection, parse, routineSchema } from './model.js'
import { actualValues, configuredMetrics, normalizedTarget, primaryMetric, validateActual } from './measurements.js'
import { clock, idle, isClock, timeUsed } from './timer.js'

export { remaining } from './timer.js'

export function flatten(routine) {
  const steps = []
  for (const section of routine.sections) {
    for (let round = 1; round <= section.rounds; round++) {
      for (const activity of section.activities) {
        for (const [setIndex, target] of activity.sets.entries()) {
          steps.push({
            key: `${section.id}:${round}:${activity.id}:${target.id}`,
            sectionId: section.id, section: section.name, sectionNotes: section.notes, round, rounds: section.rounds,
            activityId: activity.id, occurrence: `${round}:${activity.id}`, exercise: activity.exercise, mode: activity.mode,
            target, set: setIndex + 1, total: activity.sets.length, tempo: activity.tempo, notes: activity.notes,
            rests: { set: activity.restSet, exercise: activity.restAfter, round: section.restRound, section: section.restAfter },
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
    timingVersion: 2, lastAt: now, activeMs: 0, restMs: 0, undo: null, event: null, rating: { effort: null, difficulty: null, notes: '' },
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
const working = timer => timer.kind === 'exercise' || timer.kind === 'activity'

function closePhase(session, now) {
  const used = timeUsed(session.timer, now)
  return {
    ...session,
    activeMs: session.activeMs + (working(session.timer) ? used : 0),
    restMs: session.restMs + (session.timer.kind === 'rest' ? used : 0),
    timer: idle(now),
  }
}
const undoPoint = (session, keys) => ({ keys, timer: session.timer })

export function resultFor(step, result) {
  if (!result) return null
  if (result.status !== 'done') return { ...result, completion: 'skipped', actual: null, achievement: 'not-applicable' }
  const actual = actualValues(step, result.actual, { legacy: !result.completion || result.completion === 'unknown' })
  const primary = primaryMetric[step.mode]
  const achievement = !primary ? 'not-applicable' : actual[primary] == null ? 'unmeasured'
    : actual[primary] >= step.target[primary] ? 'met' : 'below'
  return { ...result, completion: result.completion ?? 'unknown', actual, achievement }
}

function restFor(step, pending) {
  if (pending.some(next => next.occurrence === step.occurrence)) return step.rests.set
  if (pending.some(next => next.sectionId === step.sectionId && next.round === step.round)) return step.rests.exercise
  if (pending.some(next => next.sectionId === step.sectionId)) return step.rests.round
  return step.rests.section
}

function complete(session, step, now, automatic = false, actual, skipped = []) {
  const before = undoPoint(session, skipped.length ? skipped.map(entry => entry.key) : [step.key])
  const state = closePhase(session, now)
  const results = { ...state.results }
  const used = working(session.timer) ? timeUsed(session.timer, now) : 0
  if (skipped.length) {
    for (const entry of skipped) results[entry.key] = { status: 'skipped', completion: 'skipped', at: now, actual: null, activeMs: entry.key === step.key ? used : 0 }
  } else {
    const target = normalizedTarget(step.mode, step.target)
    const primary = primaryMetric[step.mode]
    const performed = {
      ...target, reps: primary === 'reps' ? target.reps : null,
      distance: primary === 'distance' ? target.distance : null,
      seconds: working(session.timer) && configuredMetrics(step.mode, target).includes('seconds') ? used / 1000 : null,
      ...validateActual(step, actual),
    }
    results[step.key] = {
      status: 'done', completion: automatic ? 'timer' : 'manual', at: now, actual: actualValues(step, performed), activeMs: used,
    }
  }
  const pending = pendingSteps({ ...state, results })
  const hasPending = pending.length > 0
  const types = skipped.length ? [] : [automatic ? 'timer' : 'set']
  if (!pending.some(next => next.sectionId === step.sectionId) && !skipped.length) types.push('section')
  let timer = hasPending ? idle(now) : { kind: 'review', since: now }
  const rest = hasPending && !skipped.length ? restFor(step, pending) : 0
  if (rest > 0) {
    timer = session.automaticRest ? clock('rest', now, rest * 1000, step.key) : { kind: 'rest-offer', since: now, duration: rest * 1000, stepKey: step.key }
    if (session.automaticRest) types.push('restStart')
  }
  return { ...state, lastAt: now, results, timer, undo: before, event: signal(session, ...types) }
}

export function recover(session, now) {
  if (session.endedAt !== null || session.pausedAt !== null || !isClock(session.timer) || now < session.timer.until) return session
  const { kind, until, stepKey } = session.timer
  if (kind === 'rest') return {
    ...closePhase(session, until),
    lastAt: now,
    timer: session.automaticAdvance === false ? { kind: 'rest-done', since: now, stepKey } : idle(now),
    event: signal(session, 'restEnd'),
  }
  const step = pendingSteps(session).find(entry => entry.key === stepKey)
  if (!step) return closePhase(session, until)
  const completed = complete(session, step, until, true)
  return recover(completed, now)
}

export function transition(session, action, now) {
  now = Math.max(now, session.lastAt ?? session.startedAt)
  const state = recover(session, now)
  const next = applyAction(state, action, now)
  return next === state ? state : { ...next, lastAt: now }
}

function applyAction(state, action, now) {
  if (state.endedAt !== null) return state
  const { timer, pausedAt } = state
  const current = currentStep(state)
  const clockNow = pausedAt ?? now
  if (action.phase && (action.phase.kind !== timer.kind || action.phase.stepKey !== timer.stepKey)) return state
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
      if (!step) return state
      const started = step.mode === 'duration' ? clock('exercise', now, step.target.seconds * 1000, step.key)
        : { kind: 'activity', since: now, stepKey: step.key }
      return { ...closePhase(state, now), timer: started }
    }
    case 'complete': {
      if (pausedAt !== null || (timer.kind !== 'ready' && !working(timer))) return state
      const step = pendingSteps(state).find(entry => entry.key === action.key)
      if (!step || (working(timer) && timer.stepKey !== step.key)) return state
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
      if (!isClock(timer) && !working(timer)) return state
      return { ...closePhase(state, clockNow), timer: isClock(timer) ? clock(timer.kind, clockNow, timer.duration, timer.stepKey) : { ...timer, since: clockNow } }
    case 'undo': {
      if (!state.undo) return state
      const previous = state.undo
      const restored = previous.timer.kind === 'exercise'
        ? clock('exercise', clockNow, previous.timer.duration, previous.timer.stepKey)
        : previous.timer.kind === 'activity' ? { ...previous.timer, since: clockNow } : idle(clockNow)
      const results = previous.keys ? { ...state.results } : previous.results
      for (const key of previous.keys ?? []) delete results[key]
      return { ...closePhase(state, clockNow), results, timer: restored, undo: null, event: signal(state) }
    }
    case 'skip': {
      const step = working(timer) ? pendingSteps(state).find(item => item.key === timer.stepKey) : current
      if (pausedAt !== null || !step || step.key !== action.key || (timer.kind !== 'ready' && !working(timer))) return state
      return complete(state, step, now, false, null, pendingSteps(state).filter(entry => entry.occurrence === step.occurrence))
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
      if (!result && action.complete) return applyAction(state, { ...action, type: 'complete' }, now)
      const step = result?.status === 'done' && sessionSteps(state).find(item => item.key === action.key)
      if (!step) return state
      const edited = { ...result.actual, ...validateActual(step, action.actual) }
      for (const [value, unit] of [['distance', 'distanceUnit'], ['weight', 'weightUnit']]) {
        if (edited[value] != null && !edited[unit]) edited[unit] = step.target[unit]
      }
      return { ...state, results: { ...state.results, [action.key]: { ...result, actual: actualValues(step, edited, { legacy: !result.completion || result.completion === 'unknown' }) } } }
    }
    case 'finish':
      return { ...closePhase(state, clockNow), pausedMs: state.pausedMs + (pausedAt === null ? 0 : now - pausedAt), endedAt: now, pausedAt: null, timer: { kind: 'review', since: now }, event: signal(state, 'finish'), undo: null }
    default:
      return state
  }
}

export function summary(session, now = session.endedAt ?? session.lastAt ?? session.startedAt) {
  const steps = sessionSteps(session)
  const done = steps.filter(step => session.results[step.key]?.status === 'done')
  const exercises = new Set(done.map(step => step.occurrence)).size
  const timed = session.pausedAt ?? now
  const phaseMs = session.endedAt === null ? timeUsed(session.timer, timed) : 0
  const activeMs = Math.max(0, (session.activeMs ?? 0) + (working(session.timer) ? phaseMs : 0))
  const restMs = Math.max(0, (session.restMs ?? 0) + (session.timer.kind === 'rest' ? phaseMs : 0))
  const pausedMs = Math.max(0, (session.pausedMs ?? 0) + (session.pausedAt === null ? 0 : now - session.pausedAt))
  const elapsed = Math.max(0, now - session.startedAt)
  const measured = done.map(step => resultFor(step, session.results[step.key])).filter(result => ['met', 'below'].includes(result.achievement))
  return {
    sets: done.length, exercises, skipped: steps.filter(step => session.results[step.key]?.status === 'skipped').length,
    total: steps.length, percent: done.length === steps.length && steps.length ? 100 : Math.min(99, Math.round(done.length / Math.max(steps.length, 1) * 100)),
    activeMs, restMs, pausedMs, transitionMs: Math.max(0, elapsed - activeMs - restMs - pausedMs), elapsed,
    extraActiveMs: Math.max(0, activeMs - Object.values(session.results).reduce((sum, result) => sum + (result.activeMs ?? 0), 0)),
    legacyTiming: session.timingVersion !== 2,
    plannedSeconds: steps.reduce((sum, step) => sum + (step.mode === 'duration' ? step.target.seconds : 0), 0),
    targetsMet: measured.filter(result => result.achievement === 'met').length, targetsMeasured: measured.length,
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
