import { cloneElement, createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Image as ImageIcon, Plus, X } from 'lucide-react'
import { useData } from '../data/context.jsx'
import { preparePhoto, staticImage } from '../data/media.js'
import { lockPageScroll } from './interaction.js'

export function Button({ icon: Icon, children, variant = 'secondary', className = '', ...props }) {
  return <button type="button" className={`button ${variant} ${className}`} {...props}>{Icon && <Icon size={17} aria-hidden="true" />}{children}</button>
}
export function IconButton({ icon: Icon, label, ...props }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} {...props}><Icon size={18} aria-hidden="true" /></button>
}
export function Field({ label, hint, children, className = '' }) {
  const fieldId = useId()
  const control = cloneElement(children, { id: fieldId, 'aria-labelledby': `${fieldId}-label`, 'aria-describedby': hint ? `${fieldId}-hint` : undefined })
  return <div className={`field ${className}`}>
    <label id={`${fieldId}-label`} htmlFor={fieldId}>{label}</label>
    {control}{hint && <small id={`${fieldId}-hint`}>{hint}</small>}
  </div>
}
export function Toggle({ label, checked, onChange }) {
  return <label className="toggle"><span>{label}</span><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /></label>
}
export function NumberField({ label, value, change, min = 0, max = 100000, step = 1, optional = false, onlyValid = false }) {
  const [draft, setDraft] = useState(null)
  return <Field label={label}><input type="number" inputMode={step === 1 ? 'numeric' : 'decimal'} min={min} max={max} step={step}
    required={!optional} value={draft ?? value ?? ''} onChange={event => {
      const input = event.currentTarget
      setDraft(input.value)
      if (!onlyValid || input.validity.valid) change(input.value === '' ? (optional ? null : '') : input.valueAsNumber)
    }} onBlur={event => { if (event.currentTarget.validity.valid) setDraft(null) }} /></Field>
}
export function ErrorMessage({ children }) {
  return children ? <p className="form-error" role="alert">{children}</p> : null
}
export function Empty({ icon: Icon, title, children, action }) {
  return <div className="empty-state">{Icon && <span className="empty-icon"><Icon size={21} /></span>}<strong>{title}</strong>{children && <p>{children}</p>}{action}</div>
}
const DismissDialog = createContext(null)

function DialogContent({ className, children }) {
  const scroller = useRef(null)
  const content = useRef(null)
  const [scrollable, setScrollable] = useState(false)
  useLayoutEffect(() => {
    const body = scroller.current
    const measure = () => setScrollable(body.scrollHeight > body.clientHeight + 1)
    // The parent opens the native dialog after the first layout pass.
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    observer.observe(content.current)
    return () => observer.disconnect()
  }, [])
  const scrollByKey = event => {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return
    const body = event.currentTarget
    const destinations = {
      Home: 0, End: body.scrollHeight,
      PageUp: body.scrollTop - body.clientHeight, PageDown: body.scrollTop + body.clientHeight,
    }
    if (!Object.hasOwn(destinations, event.key)) return
    event.preventDefault()
    body.scrollTop = destinations[event.key]
  }
  return <div className="dialog-body" ref={scroller} tabIndex={scrollable ? 0 : undefined}
    role={scrollable ? 'region' : undefined} aria-label={scrollable ? 'Dialog content' : undefined} onKeyDown={scrollByKey}>
    <div ref={content} className={`dialog-content ${className}`}>{children}</div>
  </div>
}

export function DialogDismiss({ children = 'Cancel', disabled, ...props }) {
  const { dismiss, busy } = useContext(DismissDialog)
  return <Button {...props} disabled={busy || disabled} onClick={dismiss}>{children}</Button>
}

export function Dialog({ title, onClose, children, size = 'standard', actions, onSubmit, busy = false, bodyClassName = '' }) {
  const element = useRef(null)
  const label = useRef(null)
  const closing = useRef(false)
  const timer = useRef(null)
  const pointerOnBackdrop = useRef(false)
  const close = useRef(onClose)
  const heading = useId()
  useLayoutEffect(() => { close.current = onClose }, [onClose])
  useLayoutEffect(() => {
    const dialog = element.current
    const opener = document.activeElement
    const unlock = lockPageScroll()
    dialog.showModal()
    label.current.focus({ preventScroll: true })
    return () => {
      clearTimeout(timer.current)
      if (dialog.open) dialog.close()
      unlock()
      if (opener instanceof HTMLElement && opener !== document.body) {
        queueMicrotask(() => {
          if (opener.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true })
        })
      }
    }
  }, [])
  const dismiss = () => {
    if (busy || closing.current) return
    closing.current = true
    const dialog = element.current
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      close.current()
      return
    }
    dialog.dataset.closing = ''
    timer.current = setTimeout(() => close.current(), 120)
  }
  const outside = event => {
    if (event.target !== event.currentTarget) return false
    const { left, right, top, bottom } = element.current.getBoundingClientRect()
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
  }
  const Layout = onSubmit ? 'form' : 'div'
  return <DismissDialog.Provider value={{ dismiss, busy }}>
    <dialog ref={element} aria-labelledby={heading} className={`dialog dialog--${size}`}
      onCancel={event => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        dismiss()
      }}
      onPointerDown={event => { pointerOnBackdrop.current = outside(event) }}
      onPointerCancel={() => { pointerOnBackdrop.current = false }}
      onClick={event => {
        if (pointerOnBackdrop.current && outside(event)) dismiss()
        pointerOnBackdrop.current = false
      }}>
      <Layout className="dialog-inner" onSubmit={onSubmit ? event => {
        if (busy || closing.current) event.preventDefault()
        else onSubmit(event)
      } : undefined}>
        <header className="dialog-header"><h2 ref={label} id={heading} tabIndex={-1} className="dialog-title">{title}</h2><IconButton icon={X} label="Close" onClick={dismiss} disabled={busy} /></header>
        <DialogContent className={bodyClassName}>{children}</DialogContent>
        {actions && <footer className="dialog-actions">{actions}</footer>}
      </Layout>
    </dialog>
  </DismissDialog.Provider>
}
export function Confirm({ title, children, label, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Dialog title={title} onClose={onClose} size="compact" busy={busy} actions={<>
    <DialogDismiss disabled={busy} /><Button variant="danger" disabled={busy} onClick={async () => {
      setBusy(true)
      try { await onConfirm(); onClose() } catch (problem) { setError(problem.message); setBusy(false) }
    }}>{busy ? 'Working…' : label}</Button>
  </>}><p className="muted">{children}</p><ErrorMessage>{error}</ErrorMessage></Dialog>
}
export function PageTitle({ title, children, actions }) {
  return <div className="page-title"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="page-actions">{actions}</div>}</div>
}
export function SectionTitle({ title, children }) {
  return <div className="section-title"><h2>{title}</h2>{children}</div>
}
export function MoveButtons({ label, index, total, move }) {
  return <div className="inline-flex gap-1">
    <IconButton icon={ArrowUp} label={`Move ${label} up`} disabled={!index} onClick={() => move(index, index - 1)} />
    <IconButton icon={ArrowDown} label={`Move ${label} down`} disabled={index === total - 1} onClick={() => move(index, index + 1)} />
  </div>
}
export const moveItem = (list, index, next) => {
  const result = [...list]
  result.splice(next, 0, ...result.splice(index, 1))
  return result
}
export function Photo({ reference, alt, photos, loading = 'lazy', className, ...props }) {
  const { getImage, imageVersions } = useData()
  const marker = useRef(null)
  const [visible, setVisible] = useState(loading === 'eager')
  const [status, setStatus] = useState(null)
  const builtIn = staticImage.test(reference)
  const draft = photos?.find(photo => photo.id === reference && (photo.bytes || photo.load))
  const version = imageVersions.get(reference)
  const source = draft ?? version
  useEffect(() => {
    if (visible || builtIn || !marker.current) return
    if (!('IntersectionObserver' in window)) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '200px' })
    observer.observe(marker.current)
    return () => observer.disconnect()
  }, [builtIn, visible, reference])
  useEffect(() => {
    if (builtIn || !visible) return
    let alive = true
    let url
    async function load() {
      try {
        const photo = draft?.load ? await draft.load() : draft ?? await getImage(reference)
        if (alive) {
          url = URL.createObjectURL(new Blob([photo.bytes], { type: photo.type }))
          setStatus({ source, url })
        }
      } catch (problem) {
        if (alive) setStatus({ source, error: problem.message })
      }
    }
    load()
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [builtIn, draft, getImage, reference, source, visible])
  const result = status?.source === source ? status : null
  if (builtIn || result?.url) return <img src={builtIn ? reference : result.url} alt={alt} loading={loading} decoding="async" className={className} {...props} />
  return <span ref={marker} className={`photo-placeholder ${className ?? ''}`} role={alt ? 'img' : undefined} aria-label={alt ? `${alt}. ${result?.error ?? 'Loading image.'}` : undefined} title={result?.error}>
    <ImageIcon size={18} aria-hidden="true" />
    {loading === 'eager' && result?.error && <small>{result.error}</small>}
  </span>
}
export function Gallery({ exercise, show, compact = false, photos }) {
  const [expanded, setExpanded] = useState(null)
  const { data, prefs } = useData()
  const media = photos ?? data.media
  const refs = exercise.images.filter(ref => staticImage.test(ref) || media.some(photo => photo.id === ref))
  if (!(show ?? prefs.guides) || !refs.length) return null
  return <>
    <div className={`gallery ${compact ? 'compact' : ''}`}>{refs.map((ref, index) => <button type="button" key={`${ref}-${index}`} onClick={() => setExpanded(index)} aria-label={`Enlarge ${exercise.name} illustration ${index + 1}`}>
      <Photo reference={ref} photos={media} alt={`${exercise.name}, position ${index + 1}`} loading="lazy" />
    </button>)}</div>
    {expanded !== null && refs[expanded] && <Dialog title={`${exercise.name} · position ${expanded + 1}`} onClose={() => setExpanded(null)} size="wide">
      <Photo reference={refs[expanded]} photos={media} className="expanded-photo" alt={`${exercise.name}, position ${expanded + 1}`} loading="eager" />
    </Dialog>}
  </>
}
export function ImageInput({ label, refs, change, photos, addPhotos, onBusy, max = 8 }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <div className="field">
    <span>{label}</span>
    <small>JPEG, PNG or WebP. Compressed to 300 KB or less.</small>
    <div className="attachment-list">{refs.map((ref, index) => <div key={`${ref}-${index}`} className="attachment">
      <Photo reference={ref} photos={photos} alt={`Attachment ${index + 1}`} /><IconButton icon={X} label={`Remove image ${index + 1}`} disabled={busy} onClick={() => change(refs.filter((_, i) => i !== index))} />
    </div>)}</div>
    {refs.length < max && <label className="upload-control"><ImageIcon size={17} aria-hidden="true" />{busy ? 'Preparing images…' : 'Add images'}<input type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1} disabled={busy} onChange={async event => {
      const input = event.currentTarget
      const files = Array.from(input.files)
      input.value = ''
      if (!files.length) return
      if (files.length > max - refs.length) {
        setError(`Choose up to ${max - refs.length} more image${max - refs.length === 1 ? '' : 's'}.`)
        return
      }
      setError('')
      setBusy(true)
      onBusy?.(true)
      try {
        const additions = []
        for (const file of files) additions.push(await preparePhoto(file))
        addPhotos(additions)
        change([...refs, ...additions.map(value => value.id)])
      } catch (problem) { setError(problem.message) }
      finally { setBusy(false); onBusy?.(false) }
    }} /></label>}
    <ErrorMessage>{error}</ErrorMessage>
  </div>
}
export function AddButton({ children, onClick }) { return <Button icon={Plus} variant="dashed" onClick={onClick}>{children}</Button> }
export const clockText = ms => {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}
export const duration = ms => {
  const min = Math.floor(ms / 60000)
  const sec = Math.floor(ms / 1000) % 60
  if (min >= 60) return `${Math.floor(min / 60)}h ${min % 60}m`
  return min ? `${min}m ${sec}s` : `${sec}s`
}
