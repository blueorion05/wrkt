import { useState } from 'react'
import { ArrowDownRight, ArrowRight, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Clock3, Dumbbell, Flame, History, Play, Plus, Timer } from 'lucide-react'
import { addDays, asDate, consistency, formatDate, localDate, scheduled, weekDates } from '../core/calendar.js'
import { durationEstimate, workoutCount } from '../core/model.js'
import { routinePath } from '../core/routes.js'
import { summary } from '../core/session.js'
import { fromTemplate, templates } from '../data/catalog.js'
import { useData } from '../data/context.jsx'
import { Button, duration, Empty, IconButton, SectionTitle } from '../ui/components.jsx'
import { AppLink } from '../ui/routing.jsx'

export function PlanRows({ entries, routines, onStart, onEdit }) {
  return <div className="plan-rows">{entries.map(entry => {
    const routine = routines.find(item => item.id === entry.routineId)
    const details = [entry.time, !entry.rest && entry.status].filter(Boolean).join(' · ')
    return <div className="plan-row" key={entry.key}>
      <span className="small-icon">{entry.rest ? <Clock3 size={18} /> : <Dumbbell size={18} />}</span>
      <div className="grow min-w-0"><strong>{entry.rest ? 'Rest day' : routine?.name ?? entry.log?.snapshot.name ?? 'Unavailable routine'}</strong>{details && <small>{details}</small>}</div>
      {routine && ['Planned', 'Partially completed'].includes(entry.status) && <IconButton icon={Play} label={`Start ${routine.name}`} onClick={() => onStart(routine, entry.key)} />}
      <IconButton icon={ChevronRight} label="Manage scheduled item" onClick={() => onEdit(entry)} />
    </div>
  })}</div>
}
export function TemplateRows({ items = templates, onUse, onStart }) {
  return <div className="template-rows">{items.map((template, index) => <div className="template-row" key={template.id}>
    <span className={`template-icon template-tone-${index % 3}`}>{index === 1 ? <ArrowDownRight size={20} /> : index === 2 ? <Timer size={20} /> : <Dumbbell size={20} />}</span>
    <div className="grow min-w-0"><strong>{template.name}</strong><small>{template.category}</small></div>
    <IconButton icon={onUse ? Plus : Play} label={onUse ? `Customize ${template.name}` : `Start ${template.name}`} onClick={() => (onUse ?? onStart)(fromTemplate(template))} />
  </div>)}</div>
}
export function Home({ today = localDate(), onStart, onResume, onCalendar, onSchedule, onPlan, onHistory }) {
  const { data, prefs, user } = useData()
  const [selectedDay, setSelected] = useState(null)
  const selected = selectedDay ?? today
  const week = weekDates(selected)
  const logs = data.history
  const plans = data.plan
  const routines = data.routine.filter(item => !item.archived)
  const todaysPlans = scheduled(plans, logs, today)
  const featuredPlan = todaysPlans.find(item => ['Planned', 'Partially completed'].includes(item.status) && routines.some(routine => routine.id === item.routineId && workoutCount(routine)))
  const current = data.active[0]
  const featured = current?.snapshot ?? routines.find(routine => routine.id === featuredPlan?.routineId) ?? routines.find(routine => workoutCount(routine)) ?? fromTemplate(templates[0])
  const weekEntries = scheduled(plans, logs, selected)
  const { streak, planned, completed } = consistency(plans, logs, today)
  const name = (prefs.name || user?.displayName || '').trim().split(/\s+/)[0]

  return <div className="home flow">
    <div className="home-welcome">
      <div><div className="eyebrow date-label"><CalendarDays size={15} />{formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <h1>{name ? `Ready to train, ${name}?` : 'Ready to train?'}</h1><p>Your workouts, on your terms.</p></div>
      <Button icon={CalendarDays} onClick={() => onCalendar(today)}>View calendar</Button>
    </div>
    <section className="hero" aria-labelledby="quick-title">
      <div className="hero-content">
        <span className="hero-label"><span />{current ? 'IN PROGRESS' : featuredPlan ? 'ON TODAY’S SCHEDULE' : 'QUICK START'}</span>
        <h2 id="quick-title">{featured.name}</h2>
        <p>{current ? 'Pick up where you left off.' : featured.description || 'Start a guided or checklist workout.'}</p>
        <div className="hero-meta"><span><Clock3 size={15} /> {current ? `${summary(current).sets} sets completed` : `About ${Math.max(1, Math.round(durationEstimate(featured) / 60))} min`}</span><span><Dumbbell size={16} /> {workoutCount(featured)} exercises</span></div>
        <Button variant="primary" icon={Play} onClick={() => current ? onResume() : onStart(featured, featuredPlan?.key)}>{current ? 'Resume workout' : 'Start workout'}<ArrowRight size={17} /></Button>
      </div>
    </section>
    <div className="home-grid">
      <section className="panel week-panel">
        <SectionTitle title="This week"><div className="inline-flex gap-1">
          <IconButton icon={ChevronLeft} label="Previous week" onClick={() => setSelected(addDays(selected, -7))} />
          <IconButton icon={ChevronRight} label="Next week" onClick={() => setSelected(addDays(selected, 7))} />
        </div></SectionTitle>
        <div className="week-dates">{week.map(day => <button type="button" className={day === selected ? 'chosen' : ''} key={day} aria-pressed={day === selected} aria-label={formatDate(day, { weekday: 'long', month: 'long', day: 'numeric' })} onClick={() => setSelected(day)}>
          <span>{formatDate(day, { weekday: 'short' })}</span><strong>{asDate(day).getDate()}</strong><i className={scheduled(plans, logs, day).length || logs.some(log => log.date === day) ? 'marked' : ''} />
        </button>)}</div>
        <div className="agenda-head"><strong>{selected === today ? 'Today' : formatDate(selected, { weekday: 'long' })}</strong><button type="button" className="text-button" onClick={() => onSchedule(selected)}><Plus size={16} /> Schedule</button></div>
        {weekEntries.length ? <PlanRows entries={weekEntries} routines={data.routine} onStart={onStart} onEdit={onPlan} /> : <div className="agenda-empty"><CalendarDays size={19} /><span>No workouts scheduled</span></div>}
        {selected === today && Array.from({ length: 7 }, (_, index) => addDays(today, index + 1)).map(day => ({ day, items: scheduled(plans, logs, day) })).filter(value => value.items.length).slice(0, 1).map(({ day, items }) => <div className="upcoming" key={day}><strong>Upcoming · {formatDate(day)}</strong><PlanRows entries={items} routines={data.routine} onStart={onStart} onEdit={onPlan} /></div>)}
      </section>
      <section className="panel consistency-panel">
        <SectionTitle title="Consistency"><span className="accent-icon"><Flame size={21} /></span></SectionTitle>
        <div className="streak"><strong>{streak}</strong><span>day streak</span></div>
        <p className="muted">{streak ? 'Scheduled training days completed in a row.' : 'Build a rhythm that works for you.'}</p>
        <div className="consistency-line" />
        <div className="plan-count"><span><CircleCheck size={16} /> Weekly plan</span><strong>{completed} / {planned}</strong></div>
        <div className="progress-track" role="progressbar" aria-label="Weekly plan" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={Math.max(1, planned)}><div style={{ width: `${planned ? completed / planned * 100 : 0}%` }} /></div>
        <AppLink className="text-button subtle" to="/progress">View progress <ArrowRight size={15} /></AppLink>
      </section>
      <section className="panel recent-panel"><SectionTitle title="Recent activity"><AppLink className="text-button subtle" to="/progress/history">View history <ArrowRight size={15} /></AppLink></SectionTitle>
        {logs.length ? logs.slice(0, 3).map(log => <button className="log-row" type="button" key={log.id} onClick={() => onHistory(log)}><span className="small-icon"><History size={18} /></span><span className="grow"><strong>{log.snapshot.name}</strong><small>{formatDate(log.date)} · {duration(summary(log).elapsed)}</small></span><ChevronRight size={17} /></button>)
          : <Empty icon={History} title="No workouts logged yet">Your completed workouts will show up here.</Empty>}
      </section>
      <section className="panel templates-panel"><SectionTitle title={routines.length ? 'Your routines' : 'Starter routines'}><AppLink className="text-button subtle" to="/routines">Browse <ArrowRight size={15} /></AppLink></SectionTitle>
        {routines.length ? routines.slice(0, 3).map(routine => <div className="template-row" key={routine.id}>
          <span className="template-icon"><Dumbbell size={19} /></span><div className="grow"><strong>{routine.name}</strong><small>{workoutCount(routine)} exercises</small></div><AppLink className="icon-button" to={routinePath(routine.id)} aria-label={`View ${routine.name}`}><ChevronRight size={18} /></AppLink>
        </div>) : <TemplateRows items={templates.slice(0, 2)} onStart={onStart} />}
      </section>
    </div>
  </div>
}
