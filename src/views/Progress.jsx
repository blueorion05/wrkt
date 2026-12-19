import { useState } from 'react'
import { Activity, BarChart3, ChevronRight, Clock3, Dumbbell, Flame, History, ListChecks, Pencil, Plus, Ruler, Trash2 } from 'lucide-react'
import { addDays, consistency, formatDate, localDate } from '../core/calendar.js'
import { id, measurementSchema, parse } from '../core/model.js'
import { activitySeries, inRange, monthlyActivity, performance, plannedTotals, totals } from '../core/progress.js'
import { summary } from '../core/session.js'
import { useData } from '../data/context.jsx'
import { Button, Confirm, Dialog, DialogDismiss, duration, Empty, ErrorMessage, Field, IconButton, NumberField, PageTitle, SectionTitle } from '../ui/components.jsx'
import { actualText } from './Workout.jsx'
import { AppLink } from '../ui/routing.jsx'

function Bars({ items, label, unit = '', precision = 0 }) {
  const max = Math.max(...items.map(item => item.value), 0) || 1
  const print = value => new Intl.NumberFormat(undefined, { maximumFractionDigits: precision }).format(value)
  return <div className="chart" role="group" aria-label={label}>
    <div className="chart-scale" aria-hidden="true"><span>{print(max)}{unit && ` ${unit}`}</span><span>{print(max / 2)}</span><span>0</span></div>
    <ol className="bar-chart">{items.map((item, index) => <li key={`${item.label}-${index}`}>
      <div className="bar-column" aria-label={`${item.label}: ${print(item.value)} ${unit}`} role="img" tabIndex={0} onClick={event => event.currentTarget.focus({ preventScroll: true })} title={`${print(item.value)} ${unit}`}>
        <div style={{ height: `${item.value / max * 100}%` }}><span>{item.value > 0 ? print(item.value) : ''}</span></div>
      </div><small>{item.label}</small>
    </li>)}</ol>
  </div>
}
const standard = ['Body weight', 'Waist', 'Chest', 'Hip', 'Upper arm', 'Thigh']
function MeasurementEditor({ value, onClose }) {
  const { put, prefs } = useData()
  const [entry, setEntry] = useState(value ?? { id: id(), type: 'Body weight', value: '', unit: prefs.unitSystem === 'imperial' ? 'lb' : 'kg', date: localDate(), notes: '' })
  const [custom, setCustom] = useState(Boolean(value && !standard.includes(value.type)))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const patch = update => setEntry(current => ({ ...current, ...update }))
  return <Dialog title={value ? 'Edit measurement' : 'Add measurement'} onClose={onClose} busy={busy} bodyClassName="form-stack"
    actions={<><DialogDismiss /><Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save measurement'}</Button></>}
    onSubmit={async event => {
      event.preventDefault(); setBusy(true); setError('')
      try { await put('measurement', parse(measurementSchema, entry)); onClose() }
      catch (problem) { setError(problem.message); setBusy(false) }
    }}>
      <Field label="Measurement type"><select value={custom ? 'custom' : entry.type} onChange={event => {
        const name = event.target.value
        setCustom(name === 'custom')
        patch({ type: name === 'custom' ? '' : name, unit: prefs.unitSystem === 'imperial' ? (name === 'Body weight' ? 'lb' : 'in') : (name === 'Body weight' ? 'kg' : 'cm') })
      }}>{standard.map(name => <option key={name}>{name}</option>)}<option value="custom">Custom</option></select></Field>
      {custom && <Field label="Custom type name"><input value={entry.type} required maxLength={60} onChange={event => patch({ type: event.target.value })} /></Field>}
      <div className="form-grid"><NumberField label="Measurement value" value={entry.value} min={0.0001} step="any" change={value => patch({ value })} />
        <Field label="Unit"><select value={entry.unit} onChange={event => patch({ unit: event.target.value })}>{(custom ? ['kg', 'lb', 'cm', 'in'] : entry.type === 'Body weight' ? ['kg', 'lb'] : ['cm', 'in']).map(unit => <option key={unit}>{unit}</option>)}</select></Field></div>
      <Field label="Date"><input type="date" required value={entry.date} onChange={event => patch({ date: event.target.value })} /></Field>
      <Field label="Notes (optional)"><textarea value={entry.notes} maxLength={600} onChange={event => patch({ notes: event.target.value })} /></Field>
      <ErrorMessage>{error}</ErrorMessage>
  </Dialog>
}
const measures = { kg: { family: 'mass', factor: 1 }, lb: { family: 'mass', factor: 0.45359237 }, cm: { family: 'length', factor: 1 }, in: { family: 'length', factor: 2.54 } }
function Measurements({ entries }) {
  const { data, prefs, remove } = useData()
  const [editor, setEditor] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [type, setType] = useState('')
  const types = [...new Set(data.measurement.map(entry => `${entry.type} · ${measures[entry.unit].family}`))].sort()
  const chosen = types.includes(type) ? type : types[0]
  const items = entries.filter(entry => `${entry.type} · ${measures[entry.unit].family}` === chosen).sort((a, b) => b.date.localeCompare(a.date))
  const mass = chosen?.endsWith(' · mass')
  const unit = mass ? (prefs.unitSystem === 'imperial' ? 'lb' : 'kg') : (prefs.unitSystem === 'imperial' ? 'in' : 'cm')
  return <section className="panel flow compact-flow">
    <SectionTitle title="Body measurements"><Button icon={Plus} onClick={() => setEditor({})}>Add measurement</Button></SectionTitle>
    {types.length > 0 && <Field label="Measurement chart"><select value={chosen} onChange={event => setType(event.target.value)}>{types.map(value => <option key={value} value={value}>{value.split(' · ')[0]} ({value.split(' · ')[1]})</option>)}</select></Field>}
    {items.length ? <>
      <Bars items={items.slice(0, 8).reverse().map(entry => ({ label: formatDate(entry.date), value: entry.value * measures[entry.unit].factor / measures[unit].factor }))} label={`${chosen.split(' · ')[0]} measurement history`} unit={unit} precision={1} />
      <div>{items.map(entry => <div className="log-row" key={entry.id}><span className="small-icon"><Ruler size={18} /></span><div className="grow"><strong>{entry.value} {entry.unit}</strong><small>{formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' })}{entry.notes && ` · ${entry.notes}`}</small></div>
        <IconButton icon={Pencil} label="Edit measurement" onClick={() => setEditor({ value: entry })} /><IconButton icon={Trash2} label="Delete measurement" onClick={() => setDeleting(entry)} /></div>)}</div>
    </> : <Empty icon={Ruler} title="No measurements in this range">Record a measurement whenever you want to track it.</Empty>}
    {editor && <MeasurementEditor value={editor.value} onClose={() => setEditor(null)} />}
    {deleting && <Confirm title="Delete measurement?" label="Delete measurement" onClose={() => setDeleting(null)} onConfirm={() => remove('measurement', deleting.id)}>Remove this entry from your measurement history.</Confirm>}
  </section>
}

const metrics = { reps: ['Repetitions', '', {}], seconds: ['Duration', 's', {}], weight: ['Weight', 'kg', { lb: 0.45359237, kg: 1 }], distance: ['Distance', 'm', { km: 1000, mi: 1609.344, ft: 0.3048, m: 1 }] }
function Performance({ logs, all }) {
  const [choice, setChoice] = useState('')
  const [metric, setMetric] = useState('reps')
  const allRows = performance(all)
  const exercises = new Map(allRows.map(row => [row.exerciseId, row.exercise]))
  const selected = exercises.has(choice) ? choice : exercises.keys().next().value
  const rows = performance(logs).filter(row => row.exerciseId === selected)
  const available = Object.keys(metrics).filter(key => rows.some(row => row[key] != null))
  const chosen = available.includes(metric) ? metric : available[0]
  const [name, unit, factors] = metrics[chosen] ?? []
  const chartRows = chosen ? rows.filter(row => row[chosen] != null).map(row => ({ label: formatDate(row.date), date: row.date, value: row[chosen] * (factors[row[chosen + 'Unit']] ?? 1) })) : []
  const personalRecord = chosen ? allRows.reduce((best, row) => row.exerciseId === selected && row[chosen] != null
    ? Math.max(best, row[chosen] * (factors[row[chosen + 'Unit']] ?? 1)) : best, 0) : null
  const perDay = new Map()
  for (const row of chartRows) if (row.value > (perDay.get(row.date)?.value ?? -1)) perDay.set(row.date, row)
  return <section className="panel flow compact-flow">
    <SectionTitle title="Exercise performance" />
    {exercises.size > 0 && <div className="form-grid">
      <Field label="Exercise"><select value={selected} onChange={event => setChoice(event.target.value)}>{[...exercises].map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
      {available.length > 0 && <Field label="Metric"><select value={chosen} onChange={event => setMetric(event.target.value)}>{available.map(key => <option key={key} value={key}>{metrics[key][0]}</option>)}</select></Field>}
    </div>}
    {chartRows.length > 0 && <>
      <div className="record-box"><strong>{new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(personalRecord)} {unit}</strong><span>All-time {name.toLowerCase()} record</span></div>
      <Bars items={[...perDay.values()].slice(0, 8).reverse()} label={`${name}, best result per workout day`} unit={unit} precision={1} />
    </>}
    {rows.length ? <div className="summary-results">{rows.map(row => <div key={`${row.workoutId}-${row.stepKey}`}><span className="grow min-w-0"><strong>{row.workout}</strong><small>{formatDate(row.date)} · {row.section} · Round {row.round} · Set {row.set}</small></span><span className="result-figures">{actualText(row, row.mode)}</span></div>)}</div>
      : <Empty icon={Dumbbell} title="No results in this range">Completed exercise results appear here.</Empty>}
  </section>
}

export function Progress({ route, onHistory }) {
  const { data } = useData()
  const [range, setRange] = useState('30')
  const [interval, setInterval] = useState('week')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const today = localDate()
  const from = range === 'custom' ? custom.from : range === 'all' ? '' : addDays(today, 1 - Number(range))
  const to = range === 'custom' ? custom.to : range === 'all' ? '' : today
  const logs = data.history.filter(log => inRange(log.date, from, to))
  const stats = totals(logs)
  const streak = consistency(data.plan, data.history, today)
  const planned = plannedTotals(data.plan, data.history, from, to || today)
  const tabs = [['', 'Overview'], ['history', 'History'], ['performance', 'Exercises'], ['measurements', 'Measurements']]
  const chartEnd = to || today
  const chart = interval === 'month' ? monthlyActivity(logs, chartEnd) : activitySeries(logs, chartEnd, range === '7' ? 0 : range === '90' ? 13 : 5)
  const ratings = logs.filter(log => log.rating.effort != null || log.rating.difficulty != null)
  return <div className="flow">
    <PageTitle title="Progress">See the work you’ve put in, one session at a time.</PageTitle>
    <nav className="choice-group progress-tabs" aria-label="Progress views">{tabs.map(([key, name]) => <AppLink to={key ? `/progress/${key}` : '/progress'} key={key} aria-current={(route ?? '') === key ? 'page' : undefined}>{name}</AppLink>)}</nav>
    <div className="range-fields"><Field label="Date range"><select value={range} onChange={event => setRange(event.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="all">All time</option><option value="custom">Custom range</option></select></Field>
      {range === 'custom' && <><Field label="From"><input type="date" value={custom.from} max={custom.to || undefined} onChange={event => setCustom({ ...custom, from: event.target.value })} /></Field><Field label="To"><input type="date" value={custom.to} min={custom.from || undefined} onChange={event => setCustom({ ...custom, to: event.target.value })} /></Field></>}
    </div>
    {route === 'measurements' ? <Measurements entries={data.measurement.filter(entry => inRange(entry.date, from, to))} />
      : route === 'performance' ? <Performance logs={logs} all={data.history} />
        : route === 'history' ? <section className="panel"><SectionTitle title="Workout history" />
          {logs.length ? logs.map(log => <button className="log-row" type="button" key={log.id} onClick={() => onHistory(log)}><span className="small-icon"><History size={18} /></span><span className="grow"><strong>{log.snapshot.name}</strong><small>{formatDate(log.date)} · {duration(summary(log).elapsed)} · {summary(log).sets} sets</small></span><ChevronRight size={18} /></button>) : <Empty icon={History} title="No workouts in this range">Save a workout or choose another date range.</Empty>}
        </section> : <>
          <div className="metric-grid overview">{[[Activity, 'Workouts completed', stats.completed], [Clock3, 'Total workout time', duration(stats.elapsed)], [Dumbbell, 'Exercises', stats.exercises], [ListChecks, 'Sets', stats.sets]].map(([Icon, label, value]) => <div key={label} className="metric panel"><Icon size={20} /><small>{label}</small><strong>{value}</strong></div>)}</div>
          <div className="progress-grid">
            <section className="panel flow compact-flow"><SectionTitle title="Workout activity"><div className="choice-group" aria-label="Chart interval">
              <button type="button" aria-pressed={interval === 'week'} onClick={() => setInterval('week')}>{range === '7' ? 'Daily' : 'Weekly'}</button>
              <button type="button" aria-pressed={interval === 'month'} onClick={() => setInterval('month')}>Monthly</button>
            </div></SectionTitle>
              {chart.some(item => item.value) ? <Bars items={chart} label="Logged workouts by period" unit="workouts" /> : <Empty icon={BarChart3} title="No activity to chart">Your workout counts will appear after you save a session.</Empty>}</section>
            <section className="panel flow compact-flow"><SectionTitle title="Schedule consistency"><span className="accent-icon"><Flame size={19} /></span></SectionTitle>
              <div className="streak"><strong>{streak.streak}</strong><span>day streak</span></div>
              <p><strong>{planned.completed} of {planned.planned}</strong> planned workouts completed in this range.</p>
              <details className="instructions-details"><summary>How streaks are counted</summary><p>Each day with all planned workouts complete adds one day to the streak. A workout counts when all its sets are marked complete. Rest days and days without plans leave the streak intact. An unfinished or missed workout breaks it once that day ends. Rescheduled workouts count on their new date. An unplanned session counts toward a plan if its routine and date match.</p></details>
            </section>
          </div>
          <section className="panel"><SectionTitle title="Difficulty and effort" />{ratings.length ? ratings.map(log => <button className="log-row" type="button" key={log.id} onClick={() => onHistory(log)}><span className="grow"><strong>{log.snapshot.name}</strong><small>{formatDate(log.date)} · {[log.rating.difficulty && `Difficulty ${log.rating.difficulty}/5`, log.rating.effort && `Effort ${log.rating.effort}/10`].filter(Boolean).join(' · ')}</small></span><ChevronRight size={18} /></button>)
            : <Empty icon={Activity} title="No ratings in this range">Add optional ratings to a workout to see them here.</Empty>}</section>
        </>}
  </div>
}
