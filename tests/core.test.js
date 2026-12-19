import test from 'node:test'
import assert from 'node:assert/strict'
import { id, exerciseSchema, newActivity, newExercise, newRoutine, newSection, newSet, parse, routineSchema, safeMusic } from '../src/core/model.js'
import { addDays, consistency, localDate, monthDates, newPlan, planKey, scheduled, weekOf } from '../src/core/calendar.js'
import { applySessionChanges, currentStep, flatten, recover, remaining, sessionSteps, startSession, summary, transition } from '../src/core/session.js'
import { exportsFor } from '../src/core/export.js'
import { plannedTotals } from '../src/core/progress.js'
import { importPayload, sharePayload } from '../src/data/sharing.js'
import { emptyData } from '../src/data/store.js'

const exercise = { ...newExercise(), name: 'Step up' }
const another = { ...newExercise(), name: 'Walking' }
function fixture() {
  const reps = newActivity(exercise)
  reps.sets.push({ ...newSet('reps'), reps: 6, weight: 10 })
  const timed = newActivity(another, 'duration')
  timed.sets[0].seconds = 5
  const section = { ...newSection('Practice'), rounds: 2, restRound: 12, restAfter: 15, activities: [reps, timed] }
  return { ...newRoutine(), name: 'Practice day', sections: [section, { ...newSection('Finish'), activities: [newActivity(another, 'manual')] }] }
}

test('routines validate empty, custom, alternate targets, flexible sections and safe playlist links', () => {
  assert.deepEqual(parse(routineSchema, { ...newRoutine(), name: 'Empty' }).sections, [])
  const saved = parse(routineSchema, fixture())
  const edited = parse(routineSchema, { ...saved, name: 'Updated', sections: saved.sections.reverse() })
  assert.equal(edited.sections[0].name, 'Finish')
  assert.equal(edited.sections[1].activities[0].sets[1].reps, 6)
  assert.equal(parse(exerciseSchema, exercise).name, 'Step up')
  assert.throws(() => parse(exerciseSchema, newExercise()))
  assert.equal(safeMusic('javascript:alert(1)'), '')
  assert.equal(safeMusic('https://open.spotify.com.example.com/test', 'Spotify'), '')
  assert.equal(safeMusic('https://music.apple.com/us/playlist/x', 'Apple Music'), 'https://music.apple.com/us/playlist/x')
})

test('circuit order and boundary rest selection are consistent', () => {
  const steps = flatten(fixture())
  assert.deepEqual(steps.map(step => step.rest), [30, 30, 12, 30, 30, 15, 30])
  assert.deepEqual(steps.map(step => step.round), [1, 1, 1, 2, 2, 2, 1])
})

test('completing a set starts rest once and switching modes preserves the exact timer', () => {
  let state = startSession(fixture(), 10000)
  const first = currentStep(state)
  state = transition(state, { type: 'complete', key: first.key, actual: { reps: 9 } }, 11000)
  const timer = state.timer
  assert.equal(timer.until, 41000)
  assert.equal(state.results[first.key].actual.reps, 9)
  assert.strictEqual(transition(state, { type: 'complete', key: first.key }, 11500), state)
  state = transition(state, { type: 'mode', mode: 'checklist' }, 12000)
  assert.equal(state.mode, 'checklist')
  assert.strictEqual(state.timer, timer)
  assert.equal(remaining(state, 14000), 27000)
  assert.equal(recover(state, 41000).timer.kind, 'ready')
})

test('timestamps recover timed activity and rest using their original deadlines', () => {
  const routine = fixture()
  routine.sections[0].activities.reverse()
  let state = startSession(routine, 1000)
  const key = currentStep(state).key
  state = transition(state, { type: 'start', key }, 1500)
  state = JSON.parse(JSON.stringify(state))
  assert.equal(remaining(state, 4000), 2500)
  assert.equal(recover(state, 6499), state)
  const resting = recover(state, 10000)
  assert.equal(resting.results[key].at, 6500)
  assert.equal(resting.timer.kind, 'rest')
  assert.equal(resting.timer.until, 36500)
  assert.equal(resting.results[key].actual.seconds, 5)
  const resumed = recover(state, 56000)
  assert.equal(resumed.timer.kind, 'ready')
  assert.equal(resumed.restMs, 30000)
  assert.equal(summary(resumed).sets, 1)
  assert.strictEqual(recover(resumed, 59000), resumed)
})

test('rest can finish without advancing until the user continues', () => {
  let state = startSession(fixture(), 1000, { automaticAdvance: false })
  state = transition(state, { type: 'complete', key: currentStep(state).key }, 2000)
  state = recover(state, 52000)
  assert.equal(state.timer.kind, 'rest-done')
  assert.equal(state.restMs, 30000)
  assert.equal(transition(state, { type: 'complete', key: currentStep(state).key }, 53000), state)
  state = transition(state, { type: 'continue' }, 54000)
  assert.equal(state.timer.kind, 'ready')
})

test('pause, resume, timer adjustment, restart, manual rest, undo, and skip are persisted transitions', () => {
  let state = startSession(fixture(), 1000, { automaticRest: false })
  const first = currentStep(state)
  state = transition(state, { type: 'complete', key: first.key }, 3000)
  assert.equal(state.timer.kind, 'rest-offer')
  state = transition(state, { type: 'startRest' }, 5000)
  state = transition(state, { type: 'pause' }, 10000)
  assert.equal(remaining(state, 50000), 25000)
  state = transition(state, { type: 'adjust', seconds: 10 }, 50000)
  state = transition(state, { type: 'resume' }, 51000)
  assert.equal(remaining(state, 51000), 35000)
  state = transition(state, { type: 'restart' }, 52000)
  assert.equal(remaining(state, 52000), 30000)
  state = transition(state, { type: 'skipRest' }, 54000)
  assert.equal(state.timer.kind, 'ready')
  state = transition(state, { type: 'undo' }, 55000)
  assert.equal(currentStep(state).key, first.key)
  assert.equal(summary(state).sets, 0)
  state = transition(state, { type: 'skip', key: first.key }, 56500)
  assert.equal(currentStep(state).exercise.name, another.name)
  assert.equal(Object.values(state.results).filter(result => result.status === 'skipped').length, 2)
  assert.equal(summary(state).sets, 0)
})

test('session replacements preserve completed exercise identities and explicit application preserves concurrent routine edits', () => {
  const routine = fixture()
  let state = startSession(routine, 1000)
  const first = currentStep(state)
  state = transition(state, { type: 'complete', key: first.key }, 2000)
  state = transition(state, { type: 'skipRest' }, 2300)
  const second = currentStep(state)
  state = transition(state, { type: 'replace', key: second.key, exercise: another }, 2500)
  state = transition(state, { type: 'add', activity: newActivity(another) }, 2700)
  assert.equal(sessionSteps(state)[0].exercise.name, exercise.name)
  assert.equal(currentStep(state).exercise.name, another.name)
  const renamed = { ...routine, name: 'New title' }
  const applied = applySessionChanges(state, renamed)
  assert.equal(applied.name, 'New title')
  assert.equal(state.snapshot.name, routine.name)
  assert.equal(applied.sections.length, routine.sections.length + 1)
  assert.equal(applied.sections[0].activities[0].exercise.name, another.name)
  assert.equal(routine.sections[0].activities[0].exercise.name, exercise.name)
})

test('local dates, weekly and monthly boundaries, multiple plans and streak rules', () => {
  assert.equal(localDate(new Date(2026, 2, 8, 23)), '2026-03-08')
  assert.equal(addDays('2026-03-07', 2), '2026-03-09')
  assert.equal(weekOf('2026-01-01'), '2025-12-29')
  assert.equal(monthDates('2026-02-15').length, 35)
  const routine = fixture()
  const first = newPlan('2026-03-06', routine.id)
  const second = newPlan('2026-03-06', routine.id)
  const rest = { ...newPlan('2026-03-07'), rest: true }
  const missed = { ...newPlan('2026-03-08', routine.id), exceptions: { '2026-03-08': 'skipped' } }
  const moved = { ...missed, exceptions: { '2026-03-08': 'rescheduled' } }
  let log = startSession(routine, 1000, { date: first.date, plan: planKey(first, first.date) })
  log = transition(log, { type: 'complete', key: currentStep(log).key }, 2000)
  log = transition(log, { type: 'finish' }, 2100)
  assert.deepEqual(scheduled([first, second], [log], first.date).map(item => item.status).sort(), ['Completed', 'Planned'])
  assert.equal(consistency([first, rest], [log], '2026-03-08').streak, 1)
  assert.equal(consistency([first, rest, missed], [log], '2026-03-09').streak, 0)
  assert.equal(consistency([first, rest, moved], [log], '2026-03-09').streak, 1)
  assert.equal(scheduled([{ ...newPlan('2026-03-08', routine.id), weekday: 6, until: '2026-03-09' }], [], '2026-03-15').length, 0)
  const recurring = { ...newPlan('2026-03-06', routine.id), weekday: 4, exceptions: { '2026-03-13': 'rescheduled' } }
  assert.deepEqual(plannedTotals([first, rest, recurring], [log], '2026-03-06', '2026-03-27'), { planned: 4, completed: 1 })
})

test('exports include internally consistent UTC timestamps, measurements, optional ratings, and date ranges', () => {
  const routine = { ...fixture(), name: '=Untrusted, "title"' }
  let log = startSession(routine, 1000, { date: '2026-03-08' })
  log = transition(log, { type: 'complete', key: currentStep(log).key, actual: { reps: 13, weight: 2.5 } }, 5000)
  log = transition(log, { type: 'finish' }, 7500)
  log.rating = { effort: 6, difficulty: 3, notes: 'Two lines\nquoted "text"' }
  const data = { ...emptyData(), history: [log], measurement: [{ id: id(), date: '2026-03-08', type: 'Waist', value: 34, unit: 'in', notes: '' }] }
  const exports = exportsFor(data)
  assert.match(exports['workout-history'], /'=Untrusted, ""title""/)
  assert.match(exports['exercise-performance'], /"13","","2\.5","kg"/)
  assert.match(exports['body-measurements'], /"34","in"/)
  assert.match(exports['workout-ratings'], /"6","3","Two lines\nquoted ""text"""/)
  assert.equal(JSON.parse(exports['wrkt-backup']).history.length, 1)
  assert.equal(JSON.parse(exportsFor(data, '2026-03-09')['wrkt-backup']).history.length, 0)
})

test('shared snapshots exclude uploaded photos by default and imports have independent IDs', () => {
  const cover = id()
  const routine = { ...fixture(), cover, days: [1, 3] }
  const noPhotos = sharePayload(routine)
  assert.equal(noPhotos.routine.cover, '')
  assert.deepEqual(noPhotos.routine.days, [])
  const withPhoto = sharePayload(routine, [{ id: cover, name: 'Test JPEG', type: 'image/jpeg', size: 4, bytes: Uint8Array.of(255, 216, 255, 217) }], true)
  const imported = importPayload(withPhoto)
  assert.notEqual(imported.routine.id, routine.id)
  assert.notEqual(imported.routine.cover, cover)
  assert.equal(imported.media[0].id, imported.routine.cover)
})

test('shared image metadata defers fetching bytes and deduplicates concurrent loads', async () => {
  const cover = id()
  const routine = { ...fixture(), cover }
  const photo = { id: cover, type: 'image/jpeg', name: 'Test', size: 4, bytes: Uint8Array.of(255, 216, 255, 217) }
  const payload = sharePayload(routine, [photo], true)
  const { bytes, ...meta } = photo
  let fetched = 0
  const imported = importPayload({ ...payload, media: { [cover]: meta } }, async ref => {
    assert.equal(ref, cover)
    fetched++
    return photo
  })
  assert.equal(fetched, 0)
  const [first, second] = await Promise.all([imported.media[0].load(), imported.media[0].load()])
  assert.equal(fetched, 1)
  assert.equal(first.id, imported.routine.cover)
  assert.notEqual(first.id, cover)
  assert.deepEqual(first.bytes, bytes)
  assert.deepEqual(second, first)
})
