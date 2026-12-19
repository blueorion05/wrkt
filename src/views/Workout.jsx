import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronRight, Clock3, Dumbbell, Eye, EyeOff, ListChecks, Minus, Pause, Pencil, Play, Plus, RotateCcw, SkipForward, Timer, Trash2, Undo2, X } from 'lucide-react'
import { formatDate } from '../core/calendar.js'
import { applySessionChanges, currentStep, remaining, resultFor, sessionSteps, summary, transition } from '../core/session.js'
import { timeUsed } from '../core/timer.js'
import { configuredMetrics, measurementText, metricLimits, primaryMetric } from '../core/measurements.js'
import { modes, newActivity, parse, routineSchema, targetText } from '../core/model.js'
import { feedback, unlockAudio } from '../core/feedback.js'
import { useData } from '../data/context.jsx'
import { Button, clockText, Confirm, Dialog, DialogDismiss, duration, Empty, ErrorMessage, Field, Gallery, IconButton, NumberField, SectionTitle, Toggle } from '../ui/components.jsx'
import { ExercisePicker } from './Exercises.jsx'

export const ACTIVE_ID = 'current'

function useClock(session, dispatch, prefs) {
  const [now, setNow] = useState(Date.now)
  const lastEvent = useRef(session.event?.serial ?? 0)
  const lastTick = useRef('')
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    refresh()
    const interval = setInterval(refresh, 150)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearInterval(interval); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh) }
  }, [])
  const time = remaining(session, now)
  useEffect(() => {
    if (!['exercise', 'rest'].includes(session.timer.kind) || session.pausedAt !== null) return
    if (!time) {
      dispatch({ type: 'tick' }, false)
      return
    }
    const seconds = Math.ceil(time / 1000)
    const key = `${session.timer.until}.${seconds}`
    if (seconds <= 3 && lastTick.current !== key && document.visibilityState === 'visible') {
      lastTick.current = key
      feedback('countdown', prefs)
    }
  }, [time, session.timer, session.pausedAt, dispatch, prefs])
  useEffect(() => {
    const event = session.event
    if (!event || lastEvent.current >= event.serial) return
    lastEvent.current = event.serial
    if (document.visibilityState !== 'visible') return
    const next = currentStep(session)
    for (const [index, type] of event.types.entries()) {
      const announce = ['restEnd', 'set', 'timer', 'next'].includes(type) && next && session.timer.kind === 'ready'
        ? `${type === 'restEnd' ? 'Rest complete. ' : ''}Next, ${next.exercise.name}, set ${next.set}.`
        : type === 'restEnd' ? 'Rest complete.' : ''
      feedback(type, prefs, announce, index * 0.34)
    }
  }, [session, prefs])
  return session.timer.kind === 'activity' ? Math.floor(timeUsed(session.timer, session.pausedAt ?? now) / 1000) * 1000 : time
}

export function useWakeLock(active) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return
    let alive = true
    let lock
    let requesting = false
    async function wake() {
      if (document.visibilityState !== 'visible' || requesting || (lock && !lock.released)) return
      requesting = true
      try {
        const result = await navigator.wakeLock.request('screen')
        if (!alive) await result.release()
        else lock = result
      } catch {
        // Browser and battery policy can deny a wake lock.
      } finally { requesting = false }
    }
    wake()
    document.addEventListener('visibilitychange', wake)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', wake)
      lock?.release().catch(() => {})
    }
  }, [active])
}

function ActualEditor({ step, actual, onClose, onSave }) {
  const [edits, setEdits] = useState({})
  const [error, setError] = useState('')
  const fields = [
    ['reps', 'Actual repetitions', 1], ['seconds', 'Actual duration (seconds)', 'any'],
    ['weight', `Actual weight (${step.target.weightUnit})`, 'any'], ['distance', `Actual distance (${step.target.distanceUnit})`, 'any'],
  ]
  const primary = primaryMetric[step.mode]
  const enabled = configuredMetrics(step.mode, step.target)
  const visible = fields.filter(([key]) => enabled.includes(key) || (key === 'weight' && step.target.weight != null))
  return <Dialog title="Edit actual results" onClose={onClose} bodyClassName="form-stack"
    actions={<><DialogDismiss /><Button type="submit" variant="primary">{actual ? 'Save results' : 'Complete set'}</Button></>}
    onSubmit={async event => {
    event.preventDefault()
    try { await onSave(edits); onClose() } catch (problem) { setError(problem.message) }
  }}>
    <p className="muted">{step.exercise.name} · Set {step.set}</p>
    {visible.length > 0 && <div className="form-grid">{visible.map(([key, name, increment]) => <NumberField key={key} label={name}
      value={Object.hasOwn(edits, key) ? edits[key] : actual ? actual[key] : key === 'weight' || (key === primary && key !== 'seconds') ? step.target[key] : null}
      optional step={increment} max={metricLimits[key]} change={input => setEdits(previous => ({ ...previous, [key]: input }))} />)}</div>}
    {!actual && enabled.includes('seconds') && <p className="muted">Leave duration blank to use the time measured when you complete the set.</p>}
    <ErrorMessage>{error}</ErrorMessage>
  </Dialog>
}

function Instructions({ step }) {
  return <div className="exercise-instructions">
    {step.exercise.instructions.length > 0 && <ol className="instruction-list">{step.exercise.instructions.map((instruction, index) => <li key={index}>{instruction}</li>)}</ol>}
    {step.sectionNotes && <p>{step.sectionNotes}</p>}{step.notes && <p>{step.notes}</p>}{step.tempo && <p><strong>Tempo</strong> · {step.tempo}</p>}
  </div>
}
function TimerPanel({ session, time, dispatch, step }) {
  const kind = session.timer.kind
  const send = action => dispatch({ ...action, phase: session.timer })
  if (kind === 'rest-done') return <section className="timer-panel resting">
    <div className="timer-label"><CheckCircle2 size={19} /> Rest complete</div>
    {step && <p>Up next · {step.exercise.name}, set {step.set}</p>}
    <div className="timer-actions"><Button variant="primary" icon={ArrowRight} disabled={session.pausedAt !== null} onClick={() => dispatch({ type: 'continue' })}>Continue workout</Button></div>
  </section>
  if (!['exercise', 'activity', 'rest', 'rest-offer'].includes(kind)) return null
  const resting = kind === 'rest' || kind === 'rest-offer'
  return <section className={`timer-panel ${resting ? 'resting' : ''}`}>
    <div className="timer-label"><Timer size={19} />{resting ? kind === 'rest-offer' ? 'Rest is ready' : 'Rest timer' : kind === 'activity' ? 'Exercise time' : 'Exercise timer'}{session.pausedAt !== null && ' · Paused'}</div>
    <strong className="timer-value" role="timer" aria-label={resting ? 'Rest time remaining' : kind === 'activity' ? 'Exercise time elapsed' : 'Exercise time remaining'}>{clockText(kind === 'rest-offer' ? session.timer.duration : time)}</strong>
    {resting && step && <p>Up next · {step.exercise.name}, set {step.set}</p>}
    <div className="timer-actions">
      {kind === 'rest' && <><Button icon={Minus} aria-label="Subtract 10 seconds of rest" onClick={() => send({ type: 'adjust', seconds: -10 })}>10s</Button><Button icon={Plus} aria-label="Add 10 seconds of rest" onClick={() => send({ type: 'adjust', seconds: 10 })}>10s</Button></>}
      {kind === 'rest-offer' ? <Button variant="primary" icon={Play} disabled={session.pausedAt !== null} onClick={() => send({ type: 'startRest' })}>Start rest</Button> : <Button icon={session.pausedAt === null ? Pause : Play} onClick={() => send({ type: session.pausedAt === null ? 'pause' : 'resume' })}>{session.pausedAt === null ? 'Pause' : 'Resume'}</Button>}
      {kind !== 'rest-offer' && <Button icon={RotateCcw} onClick={() => send({ type: 'restart' })}>Restart</Button>}
      {resting && <Button icon={SkipForward} onClick={() => send({ type: 'skipRest' })}>Skip rest</Button>}
    </div>
  </section>
}

function Guided({ step, next, session, dispatch, guides, edit }) {
  const ready = session.timer.kind === 'ready' && session.pausedAt === null
  const running = ['exercise', 'activity'].includes(session.timer.kind) && session.timer.stepKey === step.key
  const active = running && session.pausedAt === null
  return <div className="flow compact-flow">
    <section className="panel guided-panel">
      <span className="eyebrow">{step.section}{step.rounds > 1 && ` · Round ${step.round} of ${step.rounds}`}</span>
      <h2>{step.exercise.name}</h2>
      <div className="workout-target"><span>Set {step.set} of {step.total}</span><strong>{targetText(step)}</strong></div>
      <Gallery exercise={step.exercise} show={guides} />
      <details className="instructions-details"><summary>Instructions and notes</summary><Instructions step={step} /></details>
      <div className="workout-cta">
        {!running && <Button variant={step.mode === 'duration' ? 'primary' : 'secondary'} icon={Play} disabled={!ready} onClick={() => dispatch({ type: 'start', key: step.key })}>{step.mode === 'duration' ? 'Start timer' : 'Start set'}</Button>}
        <Button variant={step.mode === 'duration' && !running ? 'secondary' : 'primary'} icon={Check} disabled={!ready && !active} onClick={() => dispatch({ type: 'complete', key: step.key })}>Complete set</Button>
        <Button icon={Pencil} disabled={(!ready && !active) || (step.mode === 'manual' && !configuredMetrics(step.mode, step.target).length && step.target.weight == null)} onClick={() => edit(step)}>Log actuals</Button>
      </div>
    </section>
    {next && <div className="next-step"><span className="small-icon"><ChevronRight size={19} /></span><div><small>UP NEXT</small><strong>{next.exercise.name} · Set {next.set}</strong></div><span>{targetText(next)}</span></div>}
  </div>
}
function Checklist({ steps, step, session, dispatch, guides, edit }) {
  const groups = new Map()
  for (const entry of steps) {
    const key = `${entry.sectionId}:${entry.round}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(entry)
  }
  return <div className="flow compact-flow">{[...groups].map(([key, entries]) => {
    const first = entries[0]
    const activities = new Map()
    for (const entry of entries) {
      if (!activities.has(entry.activityId)) activities.set(entry.activityId, [])
      activities.get(entry.activityId).push(entry)
    }
    return <details className="panel routine-section" key={key} open>
      <summary><strong>{first.section}{first.rounds > 1 && ` · Round ${first.round}`}</strong><span>{entries.filter(entry => session.results[entry.key]?.status === 'done').length} / {entries.length}</span></summary>
      {first.sectionNotes && <p className="muted">{first.sectionNotes}</p>}
      {[...activities].map(([activityId, list]) => <div className="checklist-exercise" key={activityId}>
        <div className="checklist-exercise-head"><Dumbbell size={17} /><strong>{list[0].exercise.name}</strong></div>
        <Gallery exercise={list[0].exercise} show={guides} compact />
        {list.map(entry => {
          const result = resultFor(entry, session.results[entry.key])
          const current = entry.key === step?.key
          const running = ['exercise', 'activity'].includes(session.timer.kind) && entry.key === session.timer.stepKey
          const enabled = session.pausedAt === null && (session.timer.kind === 'ready' || running)
          return <div key={entry.key} className={`checklist-row ${result?.status ?? (current ? 'current' : '')}`}>
            <div className="grow"><strong>Set {entry.set} · {result?.actual ? actualText(result.actual, entry.mode) : targetText(entry)}</strong><small>{result ? completionText(result) : running ? 'Timer running' : current ? 'Current' : 'Pending'}</small>{result?.actual && <small>Target · {targetText(entry)}</small>}</div>
            {result?.status === 'done' ? <><CheckCircle2 size={20} /><IconButton icon={Pencil} label={`Edit actuals for ${entry.exercise.name} set ${entry.set}`} onClick={() => edit(entry)} /></>
              : !result && <>{!running && <IconButton icon={Play} label={`Start ${entry.mode === 'duration' ? 'timer' : 'set'} for ${entry.exercise.name} set ${entry.set}`} disabled={!enabled} onClick={() => dispatch({ type: 'start', key: entry.key })} />}
                <IconButton icon={Check} label={`Complete ${entry.exercise.name} set ${entry.set}`} disabled={!enabled} onClick={() => dispatch({ type: 'complete', key: entry.key })} /></>}
          </div>
        })}
      </div>)}
    </details>
  })}</div>
}

function AddActivity({ exercise, onClose, add, system }) {
  const [entry, setEntry] = useState(() => newActivity(exercise, 'reps', system))
  const [error, setError] = useState('')
  const target = { reps: ['reps', 'Repetitions'], duration: ['seconds', 'Duration (seconds)'], distance: ['distance', 'Distance'] }[entry.mode]
  const patch = value => setEntry(current => ({ ...current, ...value }))
  return <Dialog title={`Add ${exercise.name}`} onClose={onClose} bodyClassName="form-stack"
    actions={<><DialogDismiss /><Button variant="primary" type="submit">Add to workout</Button></>}
    onSubmit={async event => {
      event.preventDefault()
      try { await add(entry); onClose() } catch (problem) { setError(problem.message) }
    }}>
      <p className="muted">This exercise will appear at the end of this workout.</p>
      <Field label="Activity type"><select value={entry.mode} onChange={event => setEntry({ ...newActivity(exercise, event.target.value, system), id: entry.id })}>{Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
      {target && <NumberField label={target[1]} value={entry.sets[0][target[0]]} min={entry.mode === 'distance' ? 0 : 1} max={metricLimits[target[0]]} step={entry.mode === 'distance' ? 'any' : 1} change={value => patch({ sets: [{ ...entry.sets[0], [target[0]]: value }] })} />}
      {entry.mode === 'distance' && <Field label="Distance unit"><select value={entry.sets[0].distanceUnit} onChange={event => patch({ sets: [{ ...entry.sets[0], distanceUnit: event.target.value }] })}>{['m', 'km', 'mi', 'ft'].map(unit => <option key={unit}>{unit}</option>)}</select></Field>}
      <ErrorMessage>{error}</ErrorMessage>
  </Dialog>
}

export function Workout({ session, onExit, onSaved }) {
  const { data, prefs, batch } = useData()
  const [error, setError] = useState('')
  const [picker, setPicker] = useState('')
  const [additional, setAdditional] = useState(null)
  const [actual, setActual] = useState(null)
  const [end, setEnd] = useState(false)
  const [guides, setGuides] = useState(prefs.guides)
  const [apply, setApply] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rating, setRating] = useState(session.rating)
  const steps = useMemo(() => sessionSteps(session), [session])
  const pending = useMemo(() => steps.filter(entry => !session.results[entry.key]), [steps, session.results])
  const timerStep = steps.find(entry => entry.key === session.timer.stepKey)
  const step = ['exercise', 'activity'].includes(session.timer.kind) ? timerStep ?? pending[0] : pending[0]
  const next = pending.find(entry => entry.key !== step?.key)
  const stats = useMemo(() => summary(session), [session])
  const dispatch = useCallback(async (action, sound = true, report = true) => {
    if (sound) unlockAudio()
    try {
      return await batch([{ kind: 'active', id: ACTIVE_ID, update: current => current?.id === session.id ? transition(current, action, Date.now()) : undefined }])
    } catch (problem) {
      if (report) setError(problem.message)
      else throw problem
    }
  }, [batch, session.id])
  const time = useClock(session, dispatch, prefs)
  const savedRoutine = data.routine.find(item => item.id === session.routineId)
  const changed = Boolean(Object.keys(session.replacements).length || session.additions || (session.workout && session.workout.sections.length !== session.snapshot.sections.length))
  async function finish() {
    setBusy(true)
    setError('')
    let log
    try {
      await batch([
        { kind: 'active', id: ACTIVE_ID, update: current => {
          if (current?.id !== session.id) throw new Error('This workout has already been saved or changed on another tab.')
          const ended = transition(current, { type: 'finish' }, Date.now())
          log = { ...ended, rating: { ...rating, notes: rating.notes.trim() } }
          return null
        } },
        { kind: 'history', id: session.id, update: previous => previous ?? log },
        ...(apply && savedRoutine && changed ? [{ kind: 'routine', id: savedRoutine.id, update: current => current && parse(routineSchema, applySessionChanges(log, current)) }] : []),
      ])
      unlockAudio()
      feedback('finish', prefs, 'Workout complete.')
      onSaved(log)
    } catch (problem) { setError(problem.message); setBusy(false); throw problem }
  }
  const plannedRest = ['rest', 'rest-offer', 'rest-done'].includes(session.timer.kind)
  const review = session.timer.kind === 'review'
  return <div className="workout-layout">
    <header className="workout-header">
      <Button icon={ArrowLeft} variant="ghost" onClick={onExit}>Back to home</Button>
      <div className="workout-tools">
        <IconButton icon={guides ? EyeOff : Eye} label={guides ? 'Hide illustrations' : 'Show illustrations'} aria-pressed={guides} onClick={() => setGuides(!guides)} />
        {!review && <IconButton icon={session.pausedAt === null ? Pause : Play} label={session.pausedAt === null ? 'Pause workout' : 'Resume workout'} onClick={() => dispatch({ type: session.pausedAt === null ? 'pause' : 'resume' })} />}
        <IconButton icon={X} label="End workout early" onClick={() => setEnd(true)} />
      </div>
    </header>
    <main className="workout-content flow">
      <div className="workout-heading"><div><span className="eyebrow">{review ? 'READY TO SAVE' : session.pausedAt !== null ? 'WORKOUT PAUSED' : 'ACTIVE WORKOUT'}</span><h1>{session.snapshot.name}</h1></div>
        <div className="choice-group" aria-label="Workout mode"><button type="button" aria-pressed={session.mode === 'guided'} onClick={() => dispatch({ type: 'mode', mode: 'guided' })}><Play size={15} /> Guided</button>
          <button type="button" aria-pressed={session.mode === 'checklist'} onClick={() => dispatch({ type: 'mode', mode: 'checklist' })}><ListChecks size={16} /> Checklist</button></div>
      </div>
      <div className="session-progress"><div><span>{stats.sets} of {stats.total} sets completed</span><strong>{stats.percent}%</strong></div><progress value={stats.sets} max={stats.total} aria-label="Workout completion" /></div>
      <ErrorMessage>{error}</ErrorMessage>
      <TimerPanel session={session} time={time} dispatch={dispatch} step={step} />
      {session.mode === 'guided' && step && !plannedRest && <Guided step={step} next={next} session={session} dispatch={dispatch} guides={guides} edit={setActual} />}
      {session.mode === 'checklist' && <Checklist steps={steps} step={step} session={session} dispatch={dispatch} guides={guides} edit={setActual} />}
      <div className="button-row">
        <Button icon={Undo2} disabled={!session.undo} onClick={() => dispatch({ type: 'undo' })}>Undo last set</Button>
        {step && !plannedRest && <><Button icon={SkipForward} disabled={session.pausedAt !== null} onClick={() => dispatch({ type: 'skip', key: step.key })}>Skip exercise</Button>
          <Button icon={RotateCcw} disabled={session.timer.kind !== 'ready' || session.pausedAt !== null} onClick={() => setPicker('replace')}>Replace exercise</Button></>}
        <Button icon={Plus} onClick={() => setPicker('add')}>Add exercise</Button>
      </div>
      {!review && <details className="instructions-details"><summary>Rest settings</summary>
        <Toggle label="Start rest automatically" checked={session.automaticRest} onChange={value => dispatch({ type: 'automaticRest', value })} />
        <Toggle label="Continue when rest ends" checked={session.automaticAdvance !== false} onChange={value => dispatch({ type: 'automaticAdvance', value })} />
      </details>}
      {review && <section className="panel form-stack"><SectionTitle title="Save your workout" /><RatingFields value={rating} change={setRating} />
        {changed && savedRoutine && <Toggle label="Apply added and replaced exercises to the saved routine" checked={apply} onChange={setApply} />}
        <div className="button-row justify-end"><Button icon={Check} variant="primary" disabled={busy} onClick={() => finish().catch(() => {})}>{busy ? 'Saving…' : 'Complete and save'}</Button></div>
      </section>}
    </main>
    {picker && <ExercisePicker onClose={() => setPicker('')} pick={exercise => {
      if (picker === 'replace') dispatch({ type: 'replace', key: step?.key, exercise })
      else setAdditional(exercise)
      setPicker('')
    }} />}
    {additional && <AddActivity exercise={additional} system={prefs.unitSystem} onClose={() => setAdditional(null)} add={activity => dispatch({ type: 'add', activity }, true, false)} />}
    {actual && <ActualEditor step={actual} actual={resultFor(actual, session.results[actual.key])?.actual} onClose={() => setActual(null)} onSave={async values => {
      const changed = await dispatch({ type: 'actual', key: actual.key, actual: values, complete: true }, true, false)
      if (!changed) throw new Error('This set is no longer available to log.')
    }} />}
    {end && <Dialog title="End this workout?" onClose={() => setEnd(false)} busy={busy} bodyClassName="form-stack" actions={<>
      <DialogDismiss>Keep going</DialogDismiss><Button variant="primary" disabled={busy} onClick={() => finish().catch(() => {})}>{busy ? 'Saving…' : 'End and save'}</Button>
    </>}>
      <p className="muted">Save the completed work and any optional notes.</p><RatingFields value={rating} change={setRating} />
        {changed && savedRoutine && <Toggle label="Apply added and replaced exercises to the saved routine" checked={apply} onChange={setApply} />}
      <ErrorMessage>{error}</ErrorMessage>
    </Dialog>}
  </div>
}

export function RatingFields({ value, change }) {
  return <><div className="form-grid">
    <Field label="Difficulty (optional)"><select value={value.difficulty ?? ''} onChange={event => change({ ...value, difficulty: event.target.value ? Number(event.target.value) : null })}><option value="">Unrated</option>{['Very easy', 'Easy', 'Moderate', 'Hard', 'Very hard'].map((item, i) => <option key={item} value={i + 1}>{i + 1} · {item}</option>)}</select></Field>
    <Field label="Effort (optional)" hint="1 is minimal effort, 10 is maximum."><select value={value.effort ?? ''} onChange={event => change({ ...value, effort: event.target.value ? Number(event.target.value) : null })}><option value="">Unrated</option>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1} / 10</option>)}</select></Field>
  </div><Field label="Notes (optional)"><textarea value={value.notes} maxLength={2000} onChange={event => change({ ...value, notes: event.target.value })} /></Field></>
}

export function WorkoutSummary({ log, onClose }) {
  const { batch, remove } = useData()
  const [rating, setRating] = useState(log.rating)
  const [edit, setEdit] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const ratingForm = useId()
  const stats = summary(log)
  const results = sessionSteps(log).flatMap(step => {
    const result = resultFor(step, log.results[step.key])
    return result ? [[step, result]] : []
  })
  return <><Dialog title={log.snapshot.name} onClose={onClose} size="wide" actions={edit ? <>
    <Button onClick={() => { setRating(log.rating); setError(''); setEdit(false) }}>Cancel</Button>
    <Button type="submit" form={ratingForm} variant="primary">Save notes and ratings</Button>
  </> : <>
    <Button icon={Trash2} onClick={() => setDeleting(true)}>Delete workout</Button><DialogDismiss variant="primary" icon={ArrowRight}>Done</DialogDismiss>
  </>}>
    <div className="flow compact-flow">
      <p className="muted">{formatDate(log.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {stats.percent}% complete</p>
      <div className="metric-grid summary-times">{[
        ['Total elapsed', preciseDuration(stats.elapsed)], [stats.legacyTiming ? 'Recorded activity time' : 'Active exercise', preciseDuration(stats.activeMs)],
        ['Rest', preciseDuration(stats.restMs)], ['Paused', preciseDuration(stats.pausedMs)],
        [stats.legacyTiming ? 'Other elapsed time' : 'Transitions', preciseDuration(stats.transitionMs)], ['Planned timed exercise', duration(stats.plannedSeconds * 1000)],
      ].map(([label, value]) => <div className="metric" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
      <dl className="summary-counts">{[
        ['Exercises', stats.exercises], ['Completed sets', `${stats.sets} / ${stats.total}`], ['Skipped sets', stats.skipped],
        ['Measured targets met', stats.targetsMeasured ? `${stats.targetsMet} / ${stats.targetsMeasured}` : 'None measured'],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {stats.legacyTiming ? <p className="muted">Older sessions may include setup or waiting in recorded activity time.</p>
        : <p className="muted">Active exercise includes started sets and timer attempts. Transitions include setup, waiting, and review.</p>}
      {!stats.legacyTiming && stats.extraActiveMs > 0 && <p className="muted">{preciseDuration(stats.extraActiveMs)} of active time came from attempts without a saved set result.</p>}
      <SectionTitle title="Results" />
      {results.length ? <div className="summary-results">{results.map(([step, result]) => <div key={step.key}>
        {result.status === 'done' ? <CheckCircle2 size={17} /> : <SkipForward size={17} />}
        <span className="grow min-w-0"><strong>{step.exercise.name}</strong><small>{step.section} · {step.rounds > 1 ? `Round ${step.round} · ` : ''}Set {step.set} · {completionText(result)}</small></span>
        <span className="result-figures"><strong>{result.actual ? actualText(result.actual, step.mode) : 'Skipped'}</strong>
          <small>Target · {targetText(result.actual?.side === step.target.side ? { ...step, target: { ...step.target, side: '' } } : step)}</small>
          {result.achievement === 'below' && <small>Below target</small>}{result.achievement === 'unmeasured' && <small>Target unmeasured</small>}</span>
      </div>)}</div> : <Empty icon={Clock3} title="No activities logged" />}
      {edit ? <form id={ratingForm} className="form-stack" onSubmit={async event => {
        event.preventDefault()
        try { await batch([{ kind: 'history', id: log.id, update: current => current ? { ...current, rating } : undefined }]); setEdit(false) }
        catch (problem) { setError(problem.message) }
      }}><RatingFields value={rating} change={setRating} /><ErrorMessage>{error}</ErrorMessage></form>
        : <div><p className="muted">{[rating.difficulty && `Difficulty ${rating.difficulty}/5`, rating.effort && `Effort ${rating.effort}/10`].filter(Boolean).join(' · ')}</p>{rating.notes && <p className="preserve-lines">{rating.notes}</p>}<Button variant="ghost" icon={Pencil} onClick={() => setEdit(true)}>Edit notes and ratings</Button></div>}
    </div>
  </Dialog>{deleting && <Confirm title="Delete workout?" label="Delete workout" onClose={() => setDeleting(false)} onConfirm={async () => {
    await remove('history', log.id)
    onClose()
  }}>This removes the saved workout and updates your progress and calendar.</Confirm>}</>
}
function preciseDuration(ms) {
  const hours = Math.floor(ms / 3600000)
  const minutes = Math.floor((ms % 3600000) / 60000)
  return [hours && `${hours}h`, minutes && `${minutes}m`, `${(ms % 60000) / 1000}s`].filter(Boolean).join(' ')
}
function completionText(result) {
  return { manual: 'Completed manually', timer: 'Timer completed', skipped: 'Skipped', unknown: 'Completed' }[result.completion]
}
export function actualText(value, mode) {
  const text = measurementText(value, mode)
  const primary = primaryMetric[mode]
  if (!primary || value[primary] == null) return ['Completed', text].filter(Boolean).join(' · ')
  return text
}
