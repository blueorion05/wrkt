import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Plus, RotateCcw } from 'lucide-react'
import { addDays, asDate, formatDate, localDate, monthDates, moveMonth, newPlan, occurs, planKey, scheduled, weekDates, weekday } from '../core/calendar.js'
import { days, parse, scheduleSchema } from '../core/model.js'
import { useData } from '../data/context.jsx'
import { Button, Dialog, Empty, ErrorMessage, Field, IconButton } from '../ui/components.jsx'
import { PlanRows } from './Home.jsx'

export function Calendar({ value, onClose, onStart, onAdd, onEdit, onHistory }) {
  const [date, setDate] = useState(value || localDate())
  const [mode, setMode] = useState('week')
  const { data } = useData()
  const dayList = mode === 'week' ? weekDates(date) : monthDates(date)
  const entries = scheduled(data.plan, data.history, date)
  const logs = data.history.filter(log => log.date === date && !entries.some(entry => entry.log?.id === log.id))
  const move = amount => setDate(mode === 'week' ? addDays(date, 7 * amount) : moveMonth(date, amount))
  return <Dialog title="Workout calendar" onClose={onClose} wide>
    <div className="calendar-toolbar">
      <div className="choice-group" aria-label="Calendar view">{['week', 'month'].map(key => <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}>{key === 'week' ? 'Week' : 'Month'}</button>)}</div>
      <Button onClick={() => setDate(localDate())}>Today</Button>
    </div>
    <div className="calendar-heading"><IconButton icon={ChevronLeft} label={`Previous ${mode}`} onClick={() => move(-1)} /><strong>{formatDate(date, { month: 'long', year: 'numeric' })}</strong><IconButton icon={ChevronRight} label={`Next ${mode}`} onClick={() => move(1)} /></div>
    <div className="calendar-grid">
      {days.map(day => <span key={day} className="calendar-day-title">{day}</span>)}
      {dayList.map(day => {
        const hasPlan = data.plan.some(plan => occurs(plan, day) && plan.exceptions[day] !== 'rescheduled')
        const hasLog = data.history.some(log => log.date === day)
        return <button type="button" key={day} aria-label={`${formatDate(day, { weekday: 'long', month: 'long', day: 'numeric' })}${hasLog ? ', completed workout' : hasPlan ? ', scheduled workout or rest' : ''}`} aria-pressed={date === day} className={asDate(day).getMonth() === asDate(date).getMonth() ? '' : 'adjacent'} onClick={() => setDate(day)}>{asDate(day).getDate()}<i className={hasLog ? 'logged' : hasPlan ? 'scheduled' : ''} /></button>
      })}
    </div>
    <div className="agenda-head"><strong>{formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}</strong><Button icon={Plus} onClick={() => onAdd(date)}>Schedule</Button></div>
    <PlanRows entries={entries} routines={data.routine} onStart={onStart} onEdit={onEdit} />
    {logs.map(log => <button type="button" className="log-row" onClick={() => onHistory(log)} key={log.id}><CalendarDays size={18} /><span className="grow"><strong>{log.snapshot.name}</strong><small>Workout history</small></span><ChevronRight size={17} /></button>)}
    {!entries.length && !logs.length && <Empty icon={CalendarDays} title="No entries for this day" />}
  </Dialog>
}

export function PlanEditor({ initial, date, routineId, onClose }) {
  const { data, put, batch, remove } = useData()
  const [value, setValue] = useState(() => initial ? data.plan.find(plan => plan.id === initial.id) : newPlan(date, routineId))
  const [scope, setScope] = useState('occurrence')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const occurrence = initial?.day
  const [editDate, setEditDate] = useState(occurrence ?? value?.date ?? date)
  const patch = patchValue => setValue(current => ({ ...current, ...patchValue }))
  const perform = async callback => {
    setBusy(true)
    setError('')
    try { await callback(); onClose() } catch (problem) { setError(problem.message); setBusy(false) }
  }
  const submit = event => {
    event.preventDefault()
    perform(async () => {
      if (!value.rest && !value.routineId) throw new Error('Choose a routine or mark a rest day.')
      if (initial?.weekday !== null && initial && scope === 'occurrence') {
        const original = data.plan.find(plan => plan.id === value.id)
        const revised = parse(scheduleSchema, { ...original, exceptions: { ...original.exceptions, [occurrence]: 'rescheduled' } })
        const moved = parse(scheduleSchema, { ...value, id: newPlan(editDate).id, date: editDate, weekday: null, exceptions: {} })
        const logEdits = data.history.filter(log => log.plan === planKey(original, occurrence)).map(log => ({ kind: 'history', id: log.id, update: { ...log, plan: planKey(moved, editDate) } }))
        return batch([{ kind: 'plan', id: revised.id, update: revised }, { kind: 'plan', id: moved.id, update: moved }, ...logEdits])
      }
      const valid = parse(scheduleSchema, { ...value, date: editDate, weekday: value.weekday === null ? null : weekday(editDate) })
      if (initial && initial.weekday === null && editDate !== occurrence) {
        return batch([{ kind: 'plan', id: valid.id, update: valid }, ...data.history.filter(log => log.plan === initial.key).map(log => ({ kind: 'history', id: log.id, update: { ...log, plan: planKey(valid, editDate) } }))])
      }
      return put('plan', valid)
    })
  }
  if (!value) return <Dialog title="Schedule entry" onClose={onClose}><p>This entry is no longer available.</p></Dialog>
  return <Dialog title={initial ? 'Manage schedule' : 'Schedule a workout'} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      {initial?.weekday != null && <Field label="Edit"><select value={scope} onChange={event => { setScope(event.target.value); setEditDate(event.target.value === 'series' ? value.date : occurrence) }}><option value="occurrence">This occurrence</option><option value="series">Recurring series</option></select></Field>}
      <Field label="Entry type"><select value={value.rest ? 'rest' : 'workout'} onChange={event => patch({ rest: event.target.value === 'rest' })}><option value="workout">Workout</option><option value="rest">Rest day</option></select></Field>
      {!value.rest && <Field label="Routine"><select value={value.routineId} onChange={event => patch({ routineId: event.target.value })} required><option value="">Select a routine</option>{data.routine.filter(routine => !routine.archived || routine.id === value.routineId).map(routine => <option key={routine.id} value={routine.id}>{routine.name}</option>)}</select></Field>}
      <div className="form-grid"><Field label="Date"><input type="date" required value={editDate} onChange={event => setEditDate(event.target.value)} /></Field><Field label="Time (optional)"><input type="time" value={value.time} onChange={event => patch({ time: event.target.value })} /></Field></div>
      {(!initial || initial.weekday === null || scope === 'series') && <Field label="Repeat"><select value={value.weekday === null ? 'once' : 'weekly'} onChange={event => patch({ weekday: event.target.value === 'once' ? null : weekday(editDate || date) })}><option value="once">One time</option><option value="weekly">Weekly on this weekday</option></select></Field>}
      <ErrorMessage>{error}</ErrorMessage>
      <div className="dialog-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save schedule'}</Button></div>
    </form>
    {initial && <div className="manage-actions">
      {!initial.rest && initial.status !== 'Completed' && <Button icon={initial.status === 'Skipped' ? RotateCcw : undefined} disabled={busy} onClick={() => perform(() => {
        const exceptions = { ...value.exceptions }
        if (exceptions[occurrence] === 'skipped') delete exceptions[occurrence]
        else exceptions[occurrence] = 'skipped'
        return put('plan', { ...value, exceptions })
      })}>{initial.status === 'Skipped' ? 'Restore workout' : 'Mark skipped'}</Button>}
      <Button variant="danger-outline" disabled={busy} onClick={() => perform(() => initial.weekday !== null && scope === 'occurrence'
        ? put('plan', { ...value, exceptions: { ...value.exceptions, [occurrence]: 'rescheduled' } }) : remove('plan', value.id))}>{scope === 'series' ? 'Remove series' : 'Remove from schedule'}</Button>
    </div>}
  </Dialog>
}
