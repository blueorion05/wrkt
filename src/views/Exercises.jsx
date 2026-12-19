import { useState } from 'react'
import { ArrowRight, Dumbbell, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { exerciseSchema, newExercise, parse } from '../core/model.js'
import { library } from '../data/catalog.js'
import { useData } from '../data/context.jsx'
import { Button, Confirm, Dialog, Empty, ErrorMessage, Field, Gallery, ImageInput, PageTitle, Photo } from '../ui/components.jsx'

export const splitText = value => value.split(/[,\n]/).map(item => item.trim()).filter(Boolean)

export function ExerciseBrowser({ pick, onDetail }) {
  const { data } = useData()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState({ category: '', equipment: '', difficulty: '', muscle: '' })
  const exercises = [...data.exercise, ...library]
  const options = {
    category: [...new Set(exercises.map(entry => entry.category).filter(Boolean))].sort(),
    equipment: [...new Set(exercises.flatMap(entry => entry.equipment))].sort(),
    difficulty: ['Beginner', 'Intermediate', 'Advanced'],
    muscle: [...new Set(exercises.flatMap(entry => entry.muscles))].sort(),
  }
  const needle = query.trim().toLowerCase()
  const matches = exercises.filter(entry => (!needle || [entry.name, entry.description, entry.category, ...entry.muscles, ...entry.equipment].some(value => value.toLowerCase().includes(needle)))
    && (!filter.category || entry.category === filter.category) && (!filter.equipment || entry.equipment.includes(filter.equipment))
    && (!filter.difficulty || entry.difficulty === filter.difficulty) && (!filter.muscle || entry.muscles.includes(filter.muscle)))
  return <>
    <div className="exercise-filters">
      <label className="search-field"><Search size={19} aria-hidden="true" /><input aria-label="Search exercises" placeholder="Search exercises" type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <div className="filter-grid">{Object.entries(options).map(([key, values]) => <select key={key} aria-label={`Filter by ${key}`} value={filter[key]} onChange={event => setFilter({ ...filter, [key]: event.target.value })}><option value="">All {key === 'category' ? 'categories' : key === 'muscle' ? 'muscles' : key}</option>{values.map(value => <option key={value}>{value}</option>)}</select>)}</div>
    </div>
    {matches.length ? <div className={pick ? 'picker-list' : 'exercise-list'}>{matches.map(exercise => <button type="button" className="exercise-row" onClick={() => (pick ?? onDetail)(exercise)} key={exercise.id}>
      <span className="exercise-thumb">{exercise.images[0] ? <Photo reference={exercise.images[0]} alt="" loading="lazy" /> : <Dumbbell size={22} />}</span>
      <span className="grow min-w-0"><strong>{exercise.name}</strong><small>{[exercise.category, exercise.equipment.join(', '), exercise.difficulty].filter(Boolean).join(' · ') || 'Custom exercise'}</small></span>
      {pick ? <Plus size={18} /> : <ArrowRight size={18} />}
    </button>)}</div> : <Empty icon={Search} title="No matching exercises">Try a different search or clear a filter.</Empty>}
  </>
}

export function ExercisePicker({ onClose, pick, add }) {
  return <Dialog title="Choose an exercise" onClose={onClose} wide>
    {add && <div className="mb-4"><Button icon={Plus} onClick={add}>Create custom exercise</Button></div>}
    <ExerciseBrowser pick={pick} />
  </Dialog>
}

export function ExerciseEditor({ initial, onClose, saved }) {
  const { data, batch } = useData()
  const [value, setValue] = useState(() => initial ?? newExercise())
  const [photos, setPhotos] = useState([])
  const [preparingPhotos, setPreparingPhotos] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [lists, setLists] = useState(() => ({ instructions: value.instructions.join('\n'), muscles: value.muscles.join(', '), equipment: value.equipment.join(', '), alternatives: value.alternatives.join(', ') }))
  const patch = patchValue => setValue(current => ({ ...current, ...patchValue }))
  return <Dialog title={initial ? 'Edit exercise' : 'New exercise'} onClose={onClose} wide>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault()
      if (preparingPhotos) return
      setError('')
      setBusy(true)
      try {
        const valid = parse(exerciseSchema, { ...value,
          instructions: lists.instructions.split('\n').map(item => item.trim()).filter(Boolean),
          muscles: splitText(lists.muscles), equipment: splitText(lists.equipment), alternatives: splitText(lists.alternatives),
        })
        await batch([{ kind: 'exercise', id: valid.id, update: valid }, ...photos.filter(photo => valid.images.includes(photo.id)).map(photo => ({ kind: 'media', id: photo.id, update: photo }))])
        saved?.(valid)
        onClose()
      } catch (problem) { setError(problem.message); setBusy(false) }
    }}>
      <Field label="Exercise name"><input value={value.name} onChange={event => patch({ name: event.target.value })} maxLength={100} required /></Field>
      <Field label="Description"><textarea value={value.description} onChange={event => patch({ description: event.target.value })} maxLength={600} /></Field>
      <div className="form-grid">
        <Field label="Category"><input value={value.category} onChange={event => patch({ category: event.target.value })} placeholder="e.g. Mobility" maxLength={65} /></Field>
        <Field label="Difficulty"><select value={value.difficulty} onChange={event => patch({ difficulty: event.target.value })}><option value="">Unspecified</option>{['Beginner', 'Intermediate', 'Advanced'].map(item => <option key={item}>{item}</option>)}</select></Field>
        <Field label="Muscle groups" hint="Separate entries with commas."><input value={lists.muscles} onChange={event => setLists({ ...lists, muscles: event.target.value })} /></Field>
        <Field label="Equipment" hint="Separate entries with commas."><input value={lists.equipment} onChange={event => setLists({ ...lists, equipment: event.target.value })} /></Field>
      </div>
      <Field label="Instructions" hint="Enter one step per line."><textarea value={lists.instructions} onChange={event => setLists({ ...lists, instructions: event.target.value })} rows={4} /></Field>
      <Field label="Alternatives" hint="Separate names with commas."><input value={lists.alternatives} onChange={event => setLists({ ...lists, alternatives: event.target.value })} /></Field>
      <ImageInput label="Private reference images" refs={value.images} change={images => patch({ images })} photos={[...data.media, ...photos]} addPhotos={additions => setPhotos(previous => [...previous, ...additions])} onBusy={setPreparingPhotos} />
      <ErrorMessage>{error}</ErrorMessage><div className="dialog-actions"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || preparingPhotos}>{busy ? 'Saving…' : 'Save exercise'}</Button></div>
    </form>
  </Dialog>
}

export function ExerciseDetails({ exercise, onClose, onEdit, onDelete, onAlternative }) {
  return <Dialog title={exercise.name} onClose={onClose} wide>
    <div className="flow compact-flow">
      <p className="muted">{[exercise.category, exercise.equipment.join(', '), exercise.difficulty].filter(Boolean).join(' · ')}</p>
      {exercise.description && <p>{exercise.description}</p>}
      {exercise.muscles.length > 0 && <p><strong>Muscle groups</strong> · {exercise.muscles.join(', ')}</p>}
      <Gallery exercise={exercise} />
      {exercise.instructions.length > 0 && <div className="flow compact-flow"><h3>Instructions</h3><ol className="instruction-list">{exercise.instructions.map((item, index) => <li key={index}>{item}</li>)}</ol></div>}
      {exercise.alternatives.length > 0 && <div><h3>Alternatives</h3><div className="button-row">{exercise.alternatives.map(name => {
        const match = library.find(item => item.name === name)
        return match && onAlternative ? <Button key={name} onClick={() => onAlternative(match)}>{name}</Button> : <span key={name}>{name}</span>
      })}</div></div>}
      {onEdit && <div className="dialog-actions"><Button icon={Trash2} variant="danger-outline" onClick={onDelete}>Delete</Button><Button icon={Pencil} onClick={onEdit}>Edit exercise</Button></div>}
    </div>
  </Dialog>
}

export function Exercises() {
  const { data, remove } = useData()
  const [editor, setEditor] = useState(null)
  const [detail, setDetail] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const custom = detail && data.exercise.some(item => item.id === detail.id)
  return <div className="flow">
    <PageTitle title="Exercises" actions={<Button icon={Plus} variant="primary" onClick={() => setEditor({})}>New exercise</Button>}>Browse the library or add your own movements.</PageTitle>
    <ExerciseBrowser onDetail={setDetail} />
    {detail && <ExerciseDetails exercise={detail} onClose={() => setDetail(null)} onAlternative={setDetail}
      onEdit={custom ? () => { setEditor({ value: detail }); setDetail(null) } : undefined}
      onDelete={custom ? () => { setDeleting(detail); setDetail(null) } : undefined} />}
    {editor && <ExerciseEditor initial={editor.value} onClose={() => setEditor(null)} />}
    {deleting && <Confirm title="Delete exercise?" label="Delete exercise" onClose={() => setDeleting(null)} onConfirm={() => remove('exercise', deleting.id)}>This removes {deleting.name} from your library. Existing routine and workout copies are preserved.</Confirm>}
  </div>
}
