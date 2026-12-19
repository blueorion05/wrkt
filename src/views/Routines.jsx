import { useEffect, useRef, useState } from 'react'
import { changeActivityMode, configuredMetrics, metricLimits, normalizedTarget, primaryMetric } from '../core/measurements.js'
import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, CalendarDays, Check, Copy, Dumbbell, ExternalLink, FolderOpen, Link2, Pencil, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { addDays, localDate, newPlan } from '../core/calendar.js'
import { activitySchema, copyRoutine, days, id, modes, newRoutine, newSection, newSet, parse, routineSchema, safeMusic, targetText, workoutCount } from '../core/model.js'
import { fromTemplate, recommendedActivity, templates } from '../data/catalog.js'
import { useData } from '../data/context.jsx'
import { createShare } from '../data/firebase.js'
import { routineImages, shareImageLimit, staticImage } from '../data/media.js'
import { ensureOfflineShell } from '../data/offline.js'
import { portableLink, sharePayload } from '../data/sharing.js'
import { routinePath } from '../core/routes.js'
import { AppLink } from '../ui/routing.jsx'
import { AddButton, Button, Confirm, Dialog, DialogDismiss, Empty, ErrorMessage, Field, Gallery, IconButton, ImageInput, MoveButtons, moveItem, NumberField, PageTitle, Photo, SectionTitle, Toggle } from '../ui/components.jsx'
import { ExerciseEditor, ExercisePicker } from './Exercises.jsx'
import { TemplateRows } from './Home.jsx'

function MusicLink({ routine }) {
  const music = safeMusic(routine.music.url, routine.music.provider)
  return music ? <a className="button secondary" href={music} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} /> Open {routine.music.provider === 'Custom' ? 'playlist' : routine.music.provider}</a> : null
}
export function StartDialog({ routine, onClose, onStart }) {
  const { prefs } = useData()
  const [mode, setMode] = useState(prefs.mode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <Dialog title={routine.name} onClose={onClose} busy={busy} bodyClassName="form-stack"
    actions={<><DialogDismiss /><Button icon={Play} variant="primary" disabled={busy} onClick={async () => {
        setBusy(true)
        try { await onStart(mode) } catch (problem) { setError(problem.message); setBusy(false) }
      }}>{busy ? 'Starting…' : 'Start workout'}</Button></>}>
    {routine.description && <p className="muted">{routine.description}</p>}
    <Field label="Workout mode"><select value={mode} onChange={event => setMode(event.target.value)}><option value="guided">Guided · one step at a time</option><option value="checklist">Checklist · see the full routine</option></select></Field>
    <MusicLink routine={routine} />
    <ErrorMessage>{error}</ErrorMessage>
  </Dialog>
}
export function ShareDialog({ routine, onClose }) {
  const { getImage, user, online } = useData()
  const [include, setInclude] = useState(false)
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  return <Dialog title="Share routine" onClose={onClose} busy={busy} bodyClassName="form-stack" actions={
      link ? <Button variant="primary" onClick={async () => {
        try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setError('Select and copy the link from the field above.') }
      }}>{copied ? 'Copied' : 'Copy link'}</Button> : <Button variant="primary" icon={Link2} disabled={busy} onClick={async () => {
        setBusy(true); setError(''); setCopied(false)
        try {
          const hosted = user && online
          const ids = hosted && include ? routineImages(routine).filter(ref => !staticImage.test(ref)) : []
          if (ids.length > shareImageLimit) throw new Error('A shared link can include up to four uploaded images.')
          const files = await Promise.all(ids.map(getImage))
          const value = sharePayload(routine, files, Boolean(hosted && include))
          setLink(hosted ? new URL(`/share/${await createShare(user.uid, value)}`, location.origin).href : portableLink(value))
        } catch (problem) { setError(problem.message) }
        finally { setBusy(false) }
      }}>{busy ? 'Creating link…' : 'Create link'}</Button>
    }>
    <p className="muted">Anyone with the link can view a snapshot and save their own copy, including any notes in the routine.</p>
    {user && online ? <Toggle label="Include my uploaded images" checked={include} onChange={value => { setInclude(value); setLink('') }} />
      : <p className="muted">Portable links contain routine details and built-in guides. Uploaded images stay on this device.</p>}
    {link && <Field label="Share link"><input readOnly value={link} onFocus={event => event.target.select()} /></Field>}
    <ErrorMessage>{error}</ErrorMessage>
  </Dialog>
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
  const [weightEnabled, setWeightEnabled] = useState(set.weight != null)
  const [resistanceEnabled, setResistanceEnabled] = useState(Boolean(set.resistance))
  const value = normalizedTarget(mode, set)
  const enabled = configuredMetrics(mode, set)
  const f = (key, next) => change({ ...value, [key]: next })
  const distanceUnit = <Field label="Distance unit"><select value={value.distanceUnit} onChange={event => f('distanceUnit', event.target.value)}>{['m', 'km', 'mi', 'ft'].map(unit => <option key={unit}>{unit}</option>)}</select></Field>
  const labels = { reps: 'Repetitions', seconds: 'Duration (seconds)', distance: 'Distance' }
  const extra = key => <div className="field" key={key}>
    <Toggle label={`Add ${labels[key].toLowerCase()}`} checked={enabled.includes(key)} onChange={checked => change({
      ...value, [key]: checked ? value[key] : null,
      extraMetrics: checked ? [...value.extraMetrics, key] : value.extraMetrics.filter(item => item !== key),
    })} />
    {enabled.includes(key) && <><NumberField label={`Additional ${labels[key].toLowerCase()}`} value={value[key]} change={next => f(key, next)} max={metricLimits[key]} step={key === 'distance' ? 'any' : 1} optional />
      {key === 'distance' && distanceUnit}</>}
  </div>
  return <div className="set-fields">
    {mode === 'reps' && <NumberField label="Repetitions" value={value.reps} change={next => f('reps', next)} min={1} />}
    {mode === 'duration' && <NumberField label="Duration (seconds)" value={value.seconds} change={next => f('seconds', next)} min={1} max={metricLimits.seconds} />}
    {mode === 'distance' && <><NumberField label="Distance" value={value.distance} change={next => f('distance', next)} max={metricLimits.distance} step="any" />{distanceUnit}</>}
    <Field label="Side" hint="Use separate left and right sets to record a measurement for each side."><select value={value.side} onChange={event => {
      const side = event.target.value === 'combined' ? 'both' : event.target.value
      change({ ...value, side, sideBasis: side === 'both' ? 'combined' : undefined })
    }}>
      <option value="">Unspecified</option><option value="left">Left side</option><option value="right">Right side</option><option value="both">{value.side === 'both' && !value.sideBasis ? 'Both sides (scope unspecified)' : 'Both sides combined'}</option>
      {value.side === 'both' && !value.sideBasis && <option value="combined">Both sides combined</option>}
    </select></Field>
    <details className="set-optional"><summary>Optional measurements</summary><div className="set-fields">
      {Object.keys(labels).filter(key => key !== primaryMetric[mode]).map(extra)}
      <div className="field"><Toggle label="Add weight" checked={weightEnabled} onChange={checked => { setWeightEnabled(checked); if (!checked) f('weight', null) }} />
        {weightEnabled && <><NumberField label="Weight" value={value.weight} change={next => f('weight', next)} step="any" optional />
          <Field label="Weight unit"><select value={value.weightUnit} onChange={event => f('weightUnit', event.target.value)}><option>kg</option><option>lb</option></select></Field></>}
      </div>
      <div className="field"><Toggle label="Add resistance" checked={resistanceEnabled} onChange={checked => { setResistanceEnabled(checked); if (!checked) f('resistance', '') }} />
        {resistanceEnabled && <Field label="Resistance"><input value={value.resistance} maxLength={80} onChange={event => f('resistance', event.target.value)} /></Field>}
      </div>
    </div></details>
  </div>
}

function ActivityEditor({ initial, adding, system, onClose, onSave }) {
  const [activity, setActivity] = useState(initial)
  const [count, setCount] = useState(initial.sets.length)
  const [replacing, setReplacing] = useState(false)
  const [error, setError] = useState('')
  const patch = value => setActivity(current => ({ ...current, ...value }))
  const setAt = (index, value) => setActivity(current => ({ ...current, sets: current.sets.map((set, i) => i === index ? value : set) }))
  const resize = next => {
    setCount(next)
    // Keep drafts for sets temporarily hidden while the count is edited.
    setActivity(current => {
      const added = next - current.sets.length
      if (added <= 0) return current
      const last = normalizedTarget(current.mode, current.sets.at(-1))
      const primary = primaryMetric[current.mode]
      const target = primary && !(last[primary] > 0) ? { ...last, [primary]: newSet(current.mode, system)[primary] } : last
      return { ...current, sets: [...current.sets, ...Array.from({ length: added }, () => ({ ...target, id: id() }))] }
    })
  }
  return <>
    <Dialog title={`${adding ? 'Configure' : 'Edit'} ${activity.exercise.name}`} onClose={onClose} bodyClassName="form-stack"
      actions={<><DialogDismiss /><Button type="submit" variant="primary">{adding ? 'Add exercise' : 'Save changes'}</Button></>}
      onSubmit={event => {
        event.preventDefault()
        try { onSave(parse(activitySchema, { ...activity, sets: activity.sets.slice(0, count) })) }
        catch (problem) { setError(problem.message) }
      }}>
      {!adding && <div className="button-row"><Button onClick={() => setReplacing(true)}>Replace exercise</Button></div>}
      <div className="form-grid">
        <Field label="Activity type"><select value={activity.mode} onChange={event => {
          const mode = event.target.value
          setActivity(current => changeActivityMode(current, mode, newSet(mode, system)))
        }}>{Object.entries(modes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
        <NumberField label="Number of sets" value={count} change={resize} min={1} max={100} onlyValid />
        {count > 1 && <NumberField label="Rest between sets (sec)" value={activity.restSet} change={restSet => patch({ restSet })} max={3600} onlyValid />}
        <NumberField label="Rest after exercise (sec)" value={activity.restAfter} change={restAfter => patch({ restAfter })} max={3600} onlyValid />
      </div>
      {activity.sets.slice(0, count).map((set, i) => <fieldset className="set-config" key={set.id}><legend>Set {i + 1}</legend><SetFields set={set} mode={activity.mode} change={value => setAt(i, value)} /></fieldset>)}
      <Field label="Tempo instructions"><input value={activity.tempo} maxLength={80} onChange={event => patch({ tempo: event.target.value })} /></Field>
      <Field label="Notes or instructions"><textarea value={activity.notes} maxLength={600} onChange={event => patch({ notes: event.target.value })} /></Field>
      <ErrorMessage>{error}</ErrorMessage>
    </Dialog>
    {replacing && <ExercisePicker onClose={() => setReplacing(false)} pick={exercise => { patch({ exercise }); setReplacing(false) }} />}
  </>
}
function RoutineEditor({ initial, onExit }) {
  const { data, batch, prefs } = useData()
  const [routine, setRoutine] = useState(() => initial ?? newRoutine())
  const original = useRef(routine)
  const dirty = routine !== original.current
  const saved = useRef(false)
  const [photos, setPhotos] = useState([])
  const [preparingPhotos, setPreparingPhotos] = useState(false)
  const [picker, setPicker] = useState(null)
  const [custom, setCustom] = useState(false)
  const [configuration, setConfiguration] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!dirty && !preparingPhotos) return
    const prevent = event => {
      if (saved.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const confirm = event => {
      if (!saved.current && !window.confirm('Discard unsaved changes to this routine?')) event.preventDefault()
    }
    window.addEventListener('beforeunload', prevent)
    window.addEventListener('wrkt:before-route', confirm)
    return () => { window.removeEventListener('beforeunload', prevent); window.removeEventListener('wrkt:before-route', confirm) }
  }, [dirty, preparingPhotos])
  const patch = value => setRoutine(current => ({ ...current, ...value }))
  const sectionPatch = (index, value) => setRoutine(current => ({ ...current, sections: current.sections.map((entry, i) => i === index ? { ...entry, ...value } : entry) }))
  const choose = exercise => setConfiguration({ sectionId: picker, initial: recommendedActivity(exercise, prefs.unitSystem), adding: true })
  const saveActivity = activity => {
    const { sectionId, adding } = configuration
    setRoutine(current => ({ ...current, sections: current.sections.map(section => section.id !== sectionId ? section : {
      ...section, activities: adding ? [...section.activities, activity] : section.activities.map(entry => entry.id === activity.id ? activity : entry),
    }) }))
    setConfiguration(null)
    if (adding) setPicker(null)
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
      const exists = initial && data.routine.some(item => item.id === initial.id)
      await batch([{ kind: 'routine', id: valid.id, update: current => {
        if ((exists || current) && JSON.stringify(current) !== JSON.stringify(original.current)) {
          throw new Error('This routine changed on another device. Copy your edits before reopening it.')
        }
        return valid
      } }, ...planEdits,
        ...photos.filter(photo => valid.cover === photo.id).map(photo => ({ kind: 'media', id: photo.id, update: photo }))])
      saved.current = true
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
          <NumberField label="Rounds" value={section.rounds} change={rounds => sectionPatch(index, { rounds })} min={1} max={30} onlyValid />
          {section.rounds > 1 && <NumberField label="Rest between rounds (sec)" value={section.restRound} change={restRound => sectionPatch(index, { restRound })} max={3600} onlyValid />}
          <NumberField label="Rest after section (sec)" value={section.restAfter} change={restAfter => sectionPatch(index, { restAfter })} max={3600} onlyValid />
        </div>
        <Field label="Section notes"><textarea value={section.notes} onChange={event => sectionPatch(index, { notes: event.target.value })} maxLength={600} /></Field>
        {section.activities.map((activity, activityIndex) => <div className="activity-config activity-config-bar" key={activity.id}>
          <button type="button" className="activity-label" aria-label={`Edit ${activity.exercise.name}`} onClick={() => setConfiguration({ sectionId: section.id, initial: activity, adding: false })}>
            <Dumbbell size={18} /><span><strong>{activity.exercise.name}</strong><small>{activity.sets.length} {activity.sets.length === 1 ? 'set' : 'sets'} · {modes[activity.mode]}</small></span><Pencil size={15} />
          </button>
          <MoveButtons label="exercise" index={activityIndex} total={section.activities.length} move={(from, to) => sectionPatch(index, { activities: moveItem(section.activities, from, to) })} />
          <IconButton icon={Trash2} label="Remove exercise" onClick={() => sectionPatch(index, { activities: section.activities.filter(entry => entry.id !== activity.id) })} />
        </div>)}
        <AddButton onClick={() => setPicker(section.id)}>Add exercise</AddButton>
      </section>)}
      <AddButton onClick={() => patch({ sections: [...routine.sections, newSection(`Section ${routine.sections.length + 1}`)] })}>Add section</AddButton>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="editor-actions"><Button onClick={() => onExit(initial?.id)}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || preparingPhotos}>{busy ? 'Saving…' : 'Save routine'}</Button></div>
    </form>
    {picker && <ExercisePicker onClose={() => setPicker(null)} pick={choose} add={() => setCustom(true)} />}
    {custom && <ExerciseEditor onClose={() => setCustom(false)} saved={choose} />}
    {configuration && <ActivityEditor initial={configuration.initial} adding={configuration.adding} system={prefs.unitSystem} onClose={() => setConfiguration(null)} onSave={saveActivity} />}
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

export function Routines({ route, subpage, navigate, onStart, onSchedule }) {
  const { data, put, batch, prefs, accountLoading } = useData()
  const [editor, setEditor] = useState(null)
  const [archive, setArchive] = useState(false)
  const [modal, setModal] = useState('')
  const [guides, setGuides] = useState(null)
  const [error, setError] = useState('')
  const routine = data.routine.find(value => value.id === route)
  const creating = route === 'new' && !subpage
  useEffect(() => { if (!creating) setEditor(null) }, [creating])
  const openEditor = value => {
    if (data.routine.some(item => item.id === value.id)) navigate(`${routinePath(value.id)}/edit`)
    else { setEditor(value); navigate('/routines/new') }
  }
  if (creating || (routine && subpage === 'edit')) {
    const initial = creating ? editor : routine
    return <RoutineEditor key={initial?.id ?? route} initial={initial} onExit={id => navigate(id ? routinePath(id) : '/routines')} />
  }
  if (route && !routine) return accountLoading ? <p role="status">Looking for this routine…</p>
    : <div className="flow"><PageTitle title="Routine not found">This routine is unavailable in your current library.</PageTitle><AppLink className="button primary w-fit" to="/routines">Go to routines</AppLink></div>
  const act = callback => Promise.resolve().then(callback).catch(problem => setError(problem.message))
  if (routine) return <div className="flow">
    <div><AppLink className="button ghost" to="/routines"><ArrowLeft size={17} /> Routines</AppLink></div>
    <PageTitle title={routine.name} actions={<><Button icon={Pencil} onClick={() => openEditor(routine)}>Edit</Button><Button variant="primary" icon={Play} disabled={!workoutCount(routine)} onClick={() => onStart(routine)}>Start workout</Button></>}>
      {routine.archived ? 'Archived · ' : ''}{workoutCount(routine)} exercises
    </PageTitle>
    {routine.cover && <Photo reference={routine.cover} alt="" className="routine-cover" />}
    <div className="button-row">
      <Button icon={Copy} onClick={() => act(async () => { const copy = copyRoutine(routine, `${routine.name.slice(0, 92)} copy`); await put('routine', copy); navigate(routinePath(copy.id)) })}>Duplicate</Button>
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
    <PageTitle title="Routines" actions={<AppLink className="button primary" to="/routines/new" onClick={() => setEditor(null)}><Plus size={18} /> New routine</AppLink>}>Make a workout your own, from the first set to the last.</PageTitle>
    <div className="choice-group"><button type="button" aria-pressed={!archive} onClick={() => setArchive(false)}>My routines</button><button type="button" aria-pressed={archive} onClick={() => setArchive(true)}>Archived</button></div>
    {items.length ? <div className="routine-list">{items.map(item => <AppLink key={item.id} className="routine-row" to={routinePath(item.id)}>
      <span className="routine-thumb">{item.cover ? <Photo reference={item.cover} alt="" /> : <Dumbbell size={23} />}</span><span className="grow"><strong>{item.name}</strong><small>{workoutCount(item)} exercises · {item.sections.length} sections</small></span><ArrowRight size={18} />
    </AppLink>)}</div> : <div className="panel"><Empty icon={FolderOpen} title={archive ? 'No archived routines' : 'No saved routines'}>{archive ? 'Archived routines appear here.' : 'Create a routine from scratch or customize a starter below.'}</Empty></div>}
    {!archive && <section className="panel"><SectionTitle title="Starter templates" /><TemplateRows onUse={openEditor} items={templates} /></section>}
  </div>
}
