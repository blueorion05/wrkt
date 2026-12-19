import { useState } from 'react'
import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, CalendarDays, Check, Copy, Dumbbell, ExternalLink, FolderOpen, Link2, Pencil, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { addDays, localDate, newPlan } from '../core/calendar.js'
import { copyRoutine, days, modes, newActivity, newRoutine, newSection, newSet, parse, routineSchema, safeMusic, targetText, workoutCount } from '../core/model.js'
import { fromTemplate, templates } from '../data/catalog.js'
import { useData } from '../data/context.jsx'
import { createShare } from '../data/firebase.js'
import { routineImages, shareImageLimit, staticImage } from '../data/media.js'
import { ensureOfflineShell } from '../data/offline.js'
import { portableLink, sharePayload } from '../data/sharing.js'
import { AddButton, Button, Confirm, Dialog, Empty, ErrorMessage, Field, Gallery, IconButton, ImageInput, MoveButtons, moveItem, NumberField, PageTitle, Photo, SectionTitle, Toggle } from '../ui/components.jsx'
import { ExerciseEditor, ExercisePicker } from './Exercises.jsx'
import { TemplateRows } from './Home.jsx'

export const routineLink = id => `#/routines/${id}`

function MusicLink({ routine }) {
  const music = safeMusic(routine.music.url, routine.music.provider)
  return music ? <a className="button secondary" href={music} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} /> Open {routine.music.provider === 'Custom' ? 'playlist' : routine.music.provider}</a> : null
}
export function StartDialog({ routine, onClose, onStart }) {
  const { prefs } = useData()
  const [mode, setMode] = useState(prefs.mode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <Dialog title={routine.name} onClose={onClose}>
    <div className="form-stack">
      {routine.description && <p className="muted">{routine.description}</p>}
      <Field label="Workout mode"><select value={mode} onChange={event => setMode(event.target.value)}><option value="guided">Guided · one step at a time</option><option value="checklist">Checklist · see the full routine</option></select></Field>
      <MusicLink routine={routine} />
      <ErrorMessage>{error}</ErrorMessage><div className="dialog-actions"><Button onClick={onClose}>Cancel</Button><Button icon={Play} variant="primary" disabled={busy} onClick={async () => {
        setBusy(true)
        try { await onStart(mode) } catch (problem) { setError(problem.message); setBusy(false) }
      }}>{busy ? 'Starting…' : 'Start workout'}</Button></div>
    </div>
  </Dialog>
}
export function ShareDialog({ routine, onClose }) {
  const { getImage, user, online } = useData()
  const [include, setInclude] = useState(false)
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  return <Dialog title="Share routine" onClose={onClose}><div className="form-stack">
    <p className="muted">Anyone with the link can view a snapshot and save their own copy, including any notes in the routine.</p>
    {user && online ? <Toggle label="Include my uploaded images" checked={include} onChange={value => { setInclude(value); setLink('') }} />
      : <p className="muted">Portable links contain routine details and built-in guides. Uploaded images stay on this device.</p>}
    {link && <Field label="Share link"><input readOnly value={link} onFocus={event => event.target.select()} /></Field>}
    <ErrorMessage>{error}</ErrorMessage>
    <div className="dialog-actions">
      {link ? <Button variant="primary" onClick={async () => {
        try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setError('Select and copy the link from the field above.') }
      }}>{copied ? 'Copied' : 'Copy link'}</Button> : <Button variant="primary" icon={Link2} disabled={busy} onClick={async () => {
        setBusy(true); setError(''); setCopied(false)
        try {
          const hosted = user && online
          const ids = hosted && include ? routineImages(routine).filter(ref => !staticImage.test(ref)) : []
          if (ids.length > shareImageLimit) throw new Error('A shared link can include up to four uploaded images.')
          const files = await Promise.all(ids.map(getImage))
          const value = sharePayload(routine, files, Boolean(hosted && include))
          setLink(hosted ? `${location.origin}${location.pathname}#/share/${await createShare(user.uid, value)}` : portableLink(value))
        } catch (problem) { setError(problem.message) }
        finally { setBusy(false) }
      }}>{busy ? 'Creating link…' : 'Create link'}</Button>}
    </div>
  </div></Dialog>
}

function OfflineRoutine({ routine }) {
  const { data, getImage, imageVersions, put } = useData()
  const [state, setState] = useState({ busy: false, error: '' })
  const refs = routineImages(routine)
  const signature = JSON.stringify(refs.map(ref => [ref, staticImage.test(ref) ? '' : imageVersions.get(ref)]))
  const pin = data.offline.find(entry => entry.id === routine.id)
  const downloaded = pin?.signature === signature
  return <div className="offline-routine">
    <Button icon={downloaded ? Check : ArrowDownToLine} disabled={state.busy} onClick={async () => {
      setState({ busy: true, error: '' })
      try {
        await ensureOfflineShell()
        for (const ref of refs) {
          if (staticImage.test(ref)) {
            const cached = await caches.match(ref)
            if (!cached?.headers.get('content-type')?.startsWith('image/')) throw new Error('A built-in guide is missing. Reopen WRKT online and try again.')
          } else await getImage(ref)
        }
        await put('offline', { id: routine.id, signature })
        navigator.storage?.persist?.().catch(() => {})
        setState({ busy: false, error: '' })
      } catch (problem) {
        setState({ busy: false, error: problem.message })
      }
    }}>{state.busy ? 'Downloading…' : downloaded ? 'Downloaded for offline use' : 'Download for offline use'}</Button>
    <ErrorMessage>{state.error}</ErrorMessage>
  </div>
}

function SetFields({ set, mode, change }) {
  const f = (key, value) => change({ ...set, [key]: value })
  return <div className="set-fields">
    {mode === 'reps' && <NumberField label="Repetitions" value={set.reps} change={value => f('reps', value)} min={1} />}
    {mode === 'duration' && <NumberField label="Duration (seconds)" value={set.seconds} change={value => f('seconds', value)} min={1} max={86400} />}
    {mode === 'distance' && <><NumberField label="Distance" value={set.distance} change={value => f('distance', value)} min={0.01} step="any" /><Field label="Distance unit"><select value={set.distanceUnit} onChange={event => f('distanceUnit', event.target.value)}>{['m', 'km', 'mi', 'ft'].map(unit => <option key={unit}>{unit}</option>)}</select></Field></>}
    <Field label="Side"><select value={set.side} onChange={event => f('side', event.target.value)}><option value="">Unspecified</option>{['left', 'right', 'both'].map(side => <option key={side} value={side}>{side[0].toUpperCase() + side.slice(1)}</option>)}</select></Field>
    <details className="set-optional"><summary>Optional measurements</summary><div className="set-fields">
      {mode !== 'reps' && <NumberField label="Repetitions" value={set.reps} change={value => f('reps', value)} optional />}
      {mode !== 'duration' && <NumberField label="Duration (seconds)" value={set.seconds} change={value => f('seconds', value)} max={86400} optional />}
      {mode !== 'distance' && <><NumberField label="Distance" value={set.distance} change={value => f('distance', value)} step="any" optional /><Field label="Distance unit"><select value={set.distanceUnit} onChange={event => f('distanceUnit', event.target.value)}>{['m', 'km', 'mi', 'ft'].map(unit => <option key={unit}>{unit}</option>)}</select></Field></>}
      <NumberField label="Weight" value={set.weight} change={value => f('weight', value)} step="any" optional />
      <Field label="Weight unit"><select value={set.weightUnit} onChange={event => f('weightUnit', event.target.value)}><option>kg</option><option>lb</option></select></Field>
      <Field label="Resistance"><input value={set.resistance} maxLength={80} onChange={event => f('resistance', event.target.value)} /></Field>
    </div></details>
  </div>
}

function ActivityConfig({ activity, change, replace, remove, index, total, move, system }) {
  const [open, setOpen] = useState(false)
  const patch = value => change({ ...activity, ...value })
  const setAt = (index, value) => patch({ sets: activity.sets.map((set, i) => i === index ? value : set) })
  return <div className="activity-config">
    <div className="activity-config-bar">
      <button type="button" className="activity-label" aria-expanded={open} onClick={() => setOpen(!open)}><Dumbbell size={18} /><span><strong>{activity.exercise.name}</strong><small>{activity.sets.length} {activity.sets.length === 1 ? 'set' : 'sets'} · {modes[activity.mode]}</small></span><Pencil size={15} /></button>
      <MoveButtons label="exercise" index={index} total={total} move={move} /><IconButton icon={Trash2} label="Remove exercise" onClick={remove} />
    </div>
    {open && <div className="form-stack activity-config-body">
      <div className="button-row"><Button onClick={replace}>Replace exercise</Button></div>
      <div className="form-grid">
        <Field label="Activity type"><select value={activity.mode} onChange={event => {
          const mode = event.target.value
          const initial = newSet(mode, system)
          patch({ mode, sets: activity.sets.map(set => ({ ...set,
            reps: mode === 'reps' ? set.reps || initial.reps : set.reps,
            seconds: mode === 'duration' ? set.seconds || initial.seconds : set.seconds,
            distance: mode === 'distance' ? set.distance || initial.distance : set.distance,
          })) })
        }}>{Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
        <NumberField label="Number of sets" value={activity.sets.length} change={count => {
          if (!Number.isInteger(count) || count < 1 || count > 100) return
          patch({ sets: Array.from({ length: count }, (_, i) => activity.sets[i] ?? { ...activity.sets.at(-1), id: newSet(activity.mode, system).id }) })
        }} min={1} max={100} />
        <NumberField label="Rest between sets (sec)" value={activity.restSet} change={restSet => patch({ restSet })} max={3600} />
        <NumberField label="Rest after exercise (sec)" value={activity.restAfter} change={restAfter => patch({ restAfter })} max={3600} />
      </div>
      {activity.sets.map((set, i) => <div className="set-config" key={set.id}><strong>Set {i + 1}</strong><SetFields set={set} mode={activity.mode} change={value => setAt(i, value)} /></div>)}
      <Field label="Tempo instructions"><input value={activity.tempo} maxLength={80} onChange={event => patch({ tempo: event.target.value })} /></Field>
      <Field label="Notes or instructions"><textarea value={activity.notes} maxLength={600} onChange={event => patch({ notes: event.target.value })} /></Field>
    </div>}
  </div>
}
function RoutineEditor({ initial, onExit }) {
  const { data, batch, prefs } = useData()
  const [routine, setRoutine] = useState(() => initial ?? newRoutine())
  const [photos, setPhotos] = useState([])
  const [preparingPhotos, setPreparingPhotos] = useState(false)
  const [picker, setPicker] = useState(null)
  const [custom, setCustom] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const patch = value => setRoutine(current => ({ ...current, ...value }))
  const sectionPatch = (index, value) => setRoutine(current => ({ ...current, sections: current.sections.map((entry, i) => i === index ? { ...entry, ...value } : entry) }))
  const choose = exercise => {
    const section = routine.sections[picker.section]
    const activities = picker.activity === undefined ? [...section.activities, newActivity(exercise, 'reps', prefs.unitSystem)]
      : section.activities.map((activity, i) => i === picker.activity ? { ...activity, exercise } : activity)
    sectionPatch(picker.section, { activities })
    setPicker(null)
  }
  async function save(event) {
    event.preventDefault()
    if (preparingPhotos) return
    setBusy(true)
    setError('')
    try {
      const valid = parse(routineSchema, routine)
      const today = localDate()
      const existing = data.plan.filter(plan => plan.routineDay && !plan.until && plan.routineId === valid.id)
      const planEdits = valid.days.filter(day => !existing.some(plan => plan.weekday === day)).map(day => {
        const plan = { ...newPlan(today, valid.id), weekday: day, routineDay: true }
        return { kind: 'plan', id: plan.id, update: plan }
      })
      for (const plan of existing.filter(entry => !valid.days.includes(entry.weekday))) planEdits.push({ kind: 'plan', id: plan.id, update: { ...plan, until: addDays(today, -1) } })
      await batch([{ kind: 'routine', id: valid.id, update: valid }, ...planEdits,
        ...photos.filter(photo => valid.cover === photo.id).map(photo => ({ kind: 'media', id: photo.id, update: photo }))])
      onExit(valid.id)
    } catch (problem) { setError(problem.message); setBusy(false) }
  }
  return <div className="flow editor-page">
    <div><Button variant="ghost" icon={ArrowLeft} onClick={() => onExit(initial?.id)}>Back to routines</Button></div>
    <PageTitle title={data.routine.some(item => item.id === routine.id) ? 'Edit routine' : 'New routine'} />
    <form onSubmit={save} className="form-stack">
      <div className="panel form-stack">
        <Field label="Routine name"><input value={routine.name} onChange={event => patch({ name: event.target.value })} required maxLength={100} /></Field>
        <Field label="Description"><textarea value={routine.description} onChange={event => patch({ description: event.target.value })} maxLength={600} /></Field>
        <ImageInput label="Cover image" refs={routine.cover ? [routine.cover] : []} change={refs => patch({ cover: refs[0] ?? '' })} photos={[...data.media, ...photos]} addPhotos={additions => setPhotos(previous => [...previous, ...additions])} onBusy={setPreparingPhotos} max={1} />
        <fieldset><legend>Repeat on these days</legend><div className="day-choices">{days.map((day, index) => <button type="button" key={day} aria-pressed={routine.days.includes(index)} onClick={() => patch({ days: routine.days.includes(index) ? routine.days.filter(value => value !== index) : [...routine.days, index] })}>{day}</button>)}</div></fieldset>
        <div className="form-grid"><Field label="Music provider"><select value={routine.music.provider} onChange={event => patch({ music: { ...routine.music, provider: event.target.value } })}>{['Spotify', 'Apple Music', 'Custom'].map(provider => <option key={provider}>{provider}</option>)}</select></Field>
          <Field label="Playlist link (optional)"><input type="url" value={routine.music.url} onChange={event => patch({ music: { ...routine.music, url: event.target.value } })} placeholder="https://" maxLength={2000} /></Field></div>
      </div>
      <SectionTitle title="Sections" />
      {routine.sections.map((section, index) => <section className="panel form-stack" key={section.id}>
        <div className="section-editor-heading"><Field label="Section name"><input value={section.name} onChange={event => sectionPatch(index, { name: event.target.value })} required maxLength={100} /></Field>
          <MoveButtons label="section" index={index} total={routine.sections.length} move={(a, b) => patch({ sections: moveItem(routine.sections, a, b) })} />
          <IconButton icon={Trash2} label="Remove section" onClick={() => patch({ sections: routine.sections.filter((_, i) => i !== index) })} />
        </div>
        <div className="form-grid three">
          <NumberField label="Rounds" value={section.rounds} change={rounds => sectionPatch(index, { rounds })} min={1} max={30} />
          <NumberField label="Rest between rounds (sec)" value={section.restRound} change={restRound => sectionPatch(index, { restRound })} max={3600} />
          <NumberField label="Rest after section (sec)" value={section.restAfter} change={restAfter => sectionPatch(index, { restAfter })} max={3600} />
        </div>
        <Field label="Section notes"><textarea value={section.notes} onChange={event => sectionPatch(index, { notes: event.target.value })} maxLength={600} /></Field>
        {section.activities.map((activity, activityIndex) => <ActivityConfig key={activity.id} activity={activity} index={activityIndex} total={section.activities.length} system={prefs.unitSystem}
          change={value => sectionPatch(index, { activities: section.activities.map((entry, i) => i === activityIndex ? value : entry) })}
          replace={() => setPicker({ section: index, activity: activityIndex })}
          remove={() => sectionPatch(index, { activities: section.activities.filter((_, i) => i !== activityIndex) })}
          move={(a, b) => sectionPatch(index, { activities: moveItem(section.activities, a, b) })} />)}
        <AddButton onClick={() => setPicker({ section: index })}>Add exercise</AddButton>
      </section>)}
      <AddButton onClick={() => patch({ sections: [...routine.sections, newSection(`Section ${routine.sections.length + 1}`)] })}>Add section</AddButton>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="editor-actions"><Button onClick={() => onExit(initial?.id)}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || preparingPhotos}>{busy ? 'Saving…' : 'Save routine'}</Button></div>
    </form>
    {picker && !custom && <ExercisePicker onClose={() => setPicker(null)} pick={choose} add={() => setCustom(true)} />}
    {custom && <ExerciseEditor onClose={() => setCustom(false)} saved={choose} />}
  </div>
}

export function RoutinePreview({ routine, showGuides, photos }) {
  return <div className="flow compact-flow">{routine.description && <p className="muted">{routine.description}</p>}
    {routine.sections.map(section => <details className="routine-section panel" key={section.id} open>
      <summary><strong>{section.name}</strong><span>{section.rounds > 1 ? `${section.rounds} rounds` : `${section.activities.length} exercises`}</span></summary>
      {section.notes && <p className="muted">{section.notes}</p>}
      {section.activities.map(entry => <div className="preview-exercise" key={entry.id}>
        <strong>{entry.exercise.name}</strong><p>{entry.sets.map((target, index) => `Set ${index + 1} · ${targetText({ mode: entry.mode, target })}`).join('  /  ')}</p>
        {entry.notes && <p>{entry.notes}</p>}{entry.tempo && <p>Tempo · {entry.tempo}</p>}
        <Gallery exercise={entry.exercise} compact show={showGuides} photos={photos} />
      </div>)}
    </details>)}
    {!routine.sections.length && <Empty icon={Dumbbell} title="This routine is empty">Add a section and an exercise to start a workout.</Empty>}
  </div>
}

export function Routines({ route, navigate, onStart, onSchedule }) {
  const { data, put, batch, prefs } = useData()
  const [editor, setEditor] = useState(null)
  const [archive, setArchive] = useState(false)
  const [modal, setModal] = useState('')
  const [guides, setGuides] = useState(null)
  const [error, setError] = useState('')
  const routine = data.routine.find(value => value.id === route)
  const openEditor = value => { setEditor({ value }); location.hash = '/routines/edit' }
  if (route === 'edit' || route === 'new') return <RoutineEditor key={editor?.value?.id ?? route} initial={route === 'edit' ? editor?.value : null} onExit={id => { setEditor(null); navigate(id ? `/routines/${id}` : '/routines') }} />
  const act = callback => Promise.resolve().then(callback).catch(problem => setError(problem.message))
  if (routine) return <div className="flow">
    <div><a className="button ghost" href="#/routines"><ArrowLeft size={17} /> Routines</a></div>
    <PageTitle title={routine.name} actions={<><Button icon={Pencil} onClick={() => openEditor(routine)}>Edit</Button><Button variant="primary" icon={Play} disabled={!workoutCount(routine)} onClick={() => onStart(routine)}>Start workout</Button></>}>
      {routine.archived ? 'Archived · ' : ''}{workoutCount(routine)} exercises
    </PageTitle>
    {routine.cover && <Photo reference={routine.cover} alt="" className="routine-cover" />}
    <div className="button-row">
      <Button icon={Copy} onClick={() => act(async () => { const copy = copyRoutine(routine, `${routine.name.slice(0, 92)} copy`); await put('routine', copy); navigate(`/routines/${copy.id}`) })}>Duplicate</Button>
      <Button icon={CalendarDays} onClick={() => onSchedule(routine.id)}>Schedule</Button>
      <Button icon={Link2} onClick={() => setModal('share')}>Share</Button><MusicLink routine={routine} />
      <Button icon={routine.archived ? RotateCcw : Archive} onClick={() => act(() => put('routine', { ...routine, archived: !routine.archived }))}>{routine.archived ? 'Restore' : 'Archive'}</Button>
      <Button icon={Trash2} variant="danger-outline" onClick={() => setModal('delete')}>Delete</Button>
    </div>
    <OfflineRoutine key={routine.id} routine={routine} />
    <ErrorMessage>{error}</ErrorMessage>
    <Toggle label="Show exercise guides" checked={guides ?? prefs.guides} onChange={setGuides} />
    <RoutinePreview routine={routine} showGuides={guides ?? prefs.guides} />
    {modal === 'share' && <ShareDialog routine={routine} onClose={() => setModal('')} />}
    {modal === 'delete' && <Confirm title="Delete routine?" label="Delete routine" onClose={() => setModal('')} onConfirm={async () => {
      await batch(['routine', 'offline'].map(kind => ({ kind, id: routine.id, update: null })))
      navigate('/routines')
    }}>Delete {routine.name} from your routines. Workout history retains its original snapshots.</Confirm>}
  </div>
  const items = data.routine.filter(item => item.archived === archive)
  return <div className="flow">
    <PageTitle title="Routines" actions={<a className="button primary" href="#/routines/new"><Plus size={18} /> New routine</a>}>Make a workout your own, from the first set to the last.</PageTitle>
    <div className="choice-group"><button type="button" aria-pressed={!archive} onClick={() => setArchive(false)}>My routines</button><button type="button" aria-pressed={archive} onClick={() => setArchive(true)}>Archived</button></div>
    {items.length ? <div className="routine-list">{items.map(item => <a key={item.id} className="routine-row" href={routineLink(item.id)}>
      <span className="routine-thumb">{item.cover ? <Photo reference={item.cover} alt="" /> : <Dumbbell size={23} />}</span><span className="grow"><strong>{item.name}</strong><small>{workoutCount(item)} exercises · {item.sections.length} sections</small></span><ArrowRight size={18} />
    </a>)}</div> : <div className="panel"><Empty icon={FolderOpen} title={archive ? 'No archived routines' : 'No saved routines'}>{archive ? 'Archived routines appear here.' : 'Create a routine from scratch or customize a starter below.'}</Empty></div>}
    {!archive && <section className="panel"><SectionTitle title="Starter templates" /><TemplateRows onUse={openEditor} items={templates} /></section>}
  </div>
}
