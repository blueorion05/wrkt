import { useEffect, useState } from 'react'
import { Bell, CircleUserRound, Cloud, Download, Headphones, Images, Link2, LogIn, LogOut, Monitor, ShieldCheck, Trash2, Volume2 } from 'lucide-react'
import { exportsFor, downloadExport } from '../core/export.js'
import { soundLabels } from '../core/model.js'
import { feedback, unlockAudio } from '../core/feedback.js'
import { useData } from '../data/context.jsx'
import { configured, emailAuth, eraseAccount, googleAuth, logout, myShares, reauthenticate, resetPassword, revokeShare, saveProfile } from '../data/firebase.js'
import { imageDataUrl, imageUsage, libraryBytes, libraryCount, routineImages } from '../data/media.js'
import { Button, Confirm, Dialog, Empty, ErrorMessage, Field, IconButton, PageTitle, Photo, SectionTitle, Toggle } from '../ui/components.jsx'

const message = error => ({
  'auth/invalid-credential': 'Check your email and password, then try again.',
  'auth/user-not-found': 'Check your email and password, then try again.',
  'auth/email-already-in-use': 'An account already uses this email address.',
  'auth/popup-closed-by-user': 'The sign-in window was closed.',
  'auth/popup-blocked': 'Allow popups for WRKT to continue with Google.',
  'auth/network-request-failed': 'Unable to connect. Check your connection and try again.',
  'auth/unauthorized-domain': 'This domain must be added to Firebase Authentication before signing in.',
  'auth/wrong-password': 'The password is incorrect.',
  'auth/weak-password': 'Choose a password with at least six characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a moment before trying again.',
}[error.code] ?? error.message)

export function AuthDialog({ onClose }) {
  const [view, setView] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function run(callback, keep = false) {
    setError(''); setNotice(''); setBusy(true)
    try { await callback(); if (!keep) onClose() }
    catch (problem) { setError(message(problem)) }
    finally { setBusy(false) }
  }
  return <Dialog title={view === 'reset' ? 'Reset password' : view === 'create' ? 'Create an account' : 'Sign in to WRKT'} onClose={onClose}>
    <form className="form-stack" onSubmit={event => {
      event.preventDefault()
      run(view === 'reset' ? async () => {
        try { await resetPassword(email.trim()) }
        catch (problem) { if (problem.code !== 'auth/user-not-found') throw problem }
        setNotice('If an account uses this address, a reset link will arrive shortly.')
      }
        : () => emailAuth(email.trim(), password, view === 'create'), view === 'reset')
    }}>
      <Field label="Email address"><input type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} /></Field>
      {view !== 'reset' && <Field label="Password"><input type="password" autoComplete={view === 'create' ? 'new-password' : 'current-password'} required minLength={view === 'create' ? 6 : undefined} maxLength={4096} value={password} onChange={event => setPassword(event.target.value)} /></Field>}
      <ErrorMessage>{error}</ErrorMessage>{notice && <p role="status" className="notice">{notice}</p>}
      <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Working…' : view === 'reset' ? 'Send reset link' : view === 'create' ? 'Create account' : 'Sign in'}</Button>
      {view !== 'reset' && <Button disabled={busy} onClick={() => run(googleAuth)}><span className="google-mark" aria-hidden="true">G</span> Continue with Google</Button>}
      <div className="button-row">
        {view !== 'signin' && <Button variant="ghost" onClick={() => { setView('signin'); setError(''); setNotice('') }}>Back to sign in</Button>}
        {view === 'signin' && <><Button variant="ghost" onClick={() => { setView('create'); setError('') }}>Create an account</Button><Button variant="ghost" onClick={() => { setView('reset'); setError('') }}>Forgot password?</Button></>}
      </div>
    </form>
  </Dialog>
}

function DeleteAccount({ onClose }) {
  const { user, clearLocal, setDeleting, pending } = useData()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const passwordAccount = user.providerData.some(value => value.providerId === 'password')
  return <Dialog title="Delete account and data" onClose={() => { if (!busy) onClose() }}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault()
      setBusy(true); setError('')
      try {
        const verified = await reauthenticate(password)
        setDeleting(true)
        await eraseAccount(verified)
        await clearLocal()
        onClose()
      } catch (problem) { setError(message(problem)) }
      finally { setBusy(false); setDeleting(false) }
    }}>
      <p className="muted">Permanently delete your account, private records, and shared links. Copies already imported by other people will remain available to them.</p>
      {pending > 0 && <p className="muted">This also deletes changes waiting to sync.</p>}
      {passwordAccount && <Field label="Current password"><input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></Field>}
      <Field label="Type DELETE to confirm"><input required value={confirm} onChange={event => setConfirm(event.target.value)} /></Field>
      <ErrorMessage>{error}</ErrorMessage><div className="dialog-actions"><Button disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" variant="danger" disabled={busy || confirm !== 'DELETE'}>{busy ? 'Deleting…' : 'Delete account'}</Button></div>
    </form>
  </Dialog>
}

function SharedLinks({ onClose }) {
  const { user } = useData()
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)
  useEffect(() => {
    let alive = true
    myShares(user.uid).then(list => { if (alive) setItems(list) }).catch(problem => { if (alive) setError(problem.message) })
    return () => { alive = false }
  }, [user.uid])
  return <>
    <Dialog title="Shared links" onClose={onClose}>
      <p className="muted">Revoking a link removes access to its shared snapshot.</p><ErrorMessage>{error}</ErrorMessage>
      {!error && !items && <p role="status">Loading links…</p>}
      {items?.length === 0 && <Empty icon={Link2} title="No shared links" />}
      {items?.map(item => <div className="log-row" key={item.id}><div className="grow"><strong>{item.name}</strong><small>{new Date(item.created).toLocaleDateString()}</small></div><Button variant="danger-outline" onClick={() => setSelected(item)}>Revoke</Button></div>)}
    </Dialog>
    {selected && <Confirm title="Revoke this link?" label="Revoke link" onClose={() => setSelected(null)} onConfirm={async () => {
      await revokeShare(selected.id)
      setItems(items.filter(item => item.id !== selected.id))
    }}>Anyone using this link will lose access to the shared snapshot.</Confirm>}
  </>
}

function ExportPanel() {
  const { data, getImage } = useData()
  const [range, setRange] = useState({ from: '', to: '' })
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState({ notice: '', error: '' })
  async function exportData(key) {
    if (key !== 'wrkt-backup') {
      downloadExport(key, exportsFor(data, range.from, range.to)[key])
      return
    }
    setBusy(true)
    setStatus({ notice: '', error: '' })
    try {
      let unavailable = 0
      const media = []
      for (const item of data.media) {
        try { media.push({ ...item, src: imageDataUrl(await getImage(item.id)) }) }
        catch {
          media.push({ ...item, unavailable: true })
          unavailable++
        }
      }
      downloadExport(key, exportsFor({ ...data, media }, range.from, range.to)[key])
      if (unavailable) setStatus({ notice: `Backup downloaded. ${unavailable} unavailable image${unavailable === 1 ? ' was' : 's were'} listed without file data.`, error: '' })
    } catch (error) {
      setStatus({ notice: '', error: error.message })
    } finally { setBusy(false) }
  }
  return <section className="panel form-stack">
    <SectionTitle title="Export your data"><Download size={20} /></SectionTitle>
    <div className="form-grid">
      <Field label="From (optional)"><input type="date" max={range.to || undefined} value={range.from} onChange={event => setRange({ ...range, from: event.target.value })} /></Field>
      <Field label="To (optional)"><input type="date" min={range.from || undefined} value={range.to} onChange={event => setRange({ ...range, to: event.target.value })} /></Field>
    </div>
    <div className="button-row">{Object.entries({ 'workout-history': 'Workout history CSV', 'exercise-performance': 'Exercise results CSV', 'body-measurements': 'Measurements CSV', 'workout-ratings': 'Ratings CSV', 'wrkt-backup': 'JSON backup' }).map(([key, label]) =>
      <Button key={key} icon={Download} disabled={busy || Boolean(range.from && range.to && range.from > range.to)} onClick={() => exportData(key)}>{busy && key === 'wrkt-backup' ? 'Preparing backup…' : label}</Button>)}</div>
    {status.notice && <p role="status" className="notice">{status.notice}</p>}<ErrorMessage>{status.error}</ErrorMessage>
  </section>
}

function ImageLibrary() {
  const { data, batch } = useData()
  const [visible, setVisible] = useState(12)
  const [selected, setSelected] = useState(null)
  const used = imageUsage(data.media)
  const format = bytes => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(bytes / 1_000_000)
  async function deletePhoto(photo) {
    const strip = exercise => ({ ...exercise, images: exercise.images.filter(ref => ref !== photo.id) })
    const exerciseEdits = data.exercise.filter(exercise => exercise.images.includes(photo.id)).map(exercise =>
      ({ kind: 'exercise', id: exercise.id, update: current => current && strip(current) }))
    const routineEdits = data.routine.filter(routine => routineImages(routine).includes(photo.id)).map(routine => ({
      kind: 'routine', id: routine.id,
      update: current => current && ({
        ...current, cover: current.cover === photo.id ? '' : current.cover,
        sections: current.sections.map(section => ({
          ...section, activities: section.activities.map(activity => ({ ...activity, exercise: strip(activity.exercise) })),
        })),
      }),
    }))
    await batch([...exerciseEdits, ...routineEdits, { kind: 'media', id: photo.id, update: null }])
  }
  return <section className="panel form-stack">
    <SectionTitle title="Image storage"><Images size={20} /></SectionTitle>
    <div className="flow compact-flow">
      <p className="muted">{used.count} of {libraryCount} images · {format(used.bytes)} of {format(libraryBytes)} MB · Up to 300 KB per image</p>
      <progress max={libraryBytes} value={used.bytes} aria-label="Image storage used" />
    </div>
    {data.media.length ? <div>
      {data.media.slice(0, visible).map(photo => <div className="log-row" key={photo.id}>
        <span className="exercise-thumb"><Photo reference={photo.id} alt="" /></span>
        <div className="grow min-w-0"><strong>{photo.name || 'Uploaded image'}</strong><small>{Math.ceil(photo.size / 1000)} KB</small></div>
        <IconButton icon={Trash2} label={`Delete image ${photo.name || 'Uploaded image'}`} onClick={() => setSelected(photo)} />
      </div>)}
      {data.media.length > visible && <Button onClick={() => setVisible(value => value + 12)}>Show more images</Button>}
    </div> : <p className="muted">Add a cover to a routine or a reference image to an exercise.</p>}
    {selected && <Confirm title="Delete this image?" label="Delete image" onClose={() => setSelected(null)} onConfirm={() => deletePhoto(selected)}>
      This removes the image from your library and saved routines. Published share links keep their separate copies until you revoke them.
    </Confirm>}
  </section>
}

export function Profile({ install }) {
  const { data, prefs, user, online, sync, pending, cloudError, conflicts, guestCount, savePrefs, retrySync, migrate, resolve, clearLocal } = useData()
  const [name, setName] = useState(null)
  const [modal, setModal] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [working, setWorking] = useState(false)
  const currentName = name ?? (prefs.name || user?.displayName || '')
  async function perform(action, thank) {
    setError(''); setNotice('')
    try { await action(); if (thank) setNotice(thank) }
    catch (problem) { setError(message(problem)) }
  }
  const change = patch => perform(() => savePrefs(patch))
  const reminder = checked => perform(async () => {
    if (checked) {
      if (!('Notification' in window)) throw new Error('This browser does not support notifications.')
      if (await Notification.requestPermission() !== 'granted') throw new Error('Allow notifications in your browser to enable reminders.')
    }
    await savePrefs({ reminders: checked })
  })
  return <div className="flow">
    <PageTitle title="Profile">Manage your account, preferences, and personal data.</PageTitle>
    <ErrorMessage>{error}</ErrorMessage>{notice && <div className="notice" role="status">{notice}</div>}
    <div className="profile-grid">
      <section className="panel form-stack">
        <SectionTitle title={user ? 'Your account' : 'Guest profile'}><CircleUserRound size={21} /></SectionTitle>
        <p className="muted">{user?.email ?? 'Your workouts are saved privately on this device.'}</p>
        <form className="form-stack" onSubmit={event => {
          event.preventDefault()
          perform(async () => {
            await savePrefs({ name: currentName.trim() })
            if (user && online) await saveProfile(currentName.trim())
            setName(null)
          }, 'Profile saved.')
        }}><Field label="Display name"><input value={currentName} maxLength={80} onChange={event => setName(event.target.value)} autoComplete="name" /></Field><div><Button type="submit">Save profile</Button></div></form>
        {!user && <div className="button-row"><Button variant="primary" icon={LogIn} disabled={!configured || !online} onClick={() => setModal('auth')}>Sign in or create account</Button></div>}
        {!user && !configured && <p className="muted">Account sign-in becomes available when Firebase is configured.</p>}
        {user && <div className="button-row"><Button icon={LogOut} onClick={() => pending ? setModal('signout') : perform(logout)}>Sign out</Button><Button icon={Link2} disabled={!online} onClick={() => setModal('shares')}>Shared links</Button></div>}
      </section>
      <section className="panel form-stack">
        <SectionTitle title="Data and sync"><Cloud size={21} /></SectionTitle>
        <p className="sync-line"><span className={`status-dot ${online && !cloudError && !pending ? 'healthy' : ''}`} />{sync}</p>
        <ErrorMessage>{cloudError}</ErrorMessage>
        {(cloudError || pending > 0) && user && <Button disabled={!online} onClick={retrySync}>Retry sync</Button>}
        {user && guestCount > 0 && <div className="migration-box"><strong>Bring your guest data</strong><p>You can copy routines, workouts, and other locally saved records to this account.</p><Button disabled={working} onClick={() => {
          setWorking(true); perform(migrate, 'Guest data copied. Cloud sync will continue when connected.').finally(() => setWorking(false))
        }}>{working ? 'Transferring…' : 'Transfer guest data'}</Button></div>}
        {conflicts.map(record => <div className="migration-box" key={record.key}>
          <strong>{record.kind === 'active' ? 'Current workout' : record.payload?.name ?? record.conflict.payload?.name ?? record.kind}</strong><p>Different versions were saved on this device and in your account.</p>
          <div className="button-row"><Button onClick={() => perform(() => resolve(record.key, true))}>Keep this device</Button><Button onClick={() => perform(() => resolve(record.key, false))}>Use cloud version</Button></div>
        </div>)}
      </section>
    </div>
    <div className="profile-grid">
      <section className="panel form-stack">
        <SectionTitle title="Appearance and workout"><Monitor size={21} /></SectionTitle>
        <div className="form-grid"><Field label="Appearance"><select value={prefs.theme} onChange={event => change({ theme: event.target.value })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></Field>
          <Field label="Default units"><select value={prefs.unitSystem} onChange={event => change({ unitSystem: event.target.value })}><option value="metric">Metric</option><option value="imperial">Imperial</option></select></Field></div>
        <Field label="Default workout mode"><select value={prefs.mode} onChange={event => change({ mode: event.target.value })}><option value="guided">Guided</option><option value="checklist">Checklist</option></select></Field>
        <Toggle label="Show exercise guides" checked={prefs.guides} onChange={guides => change({ guides })} />
        <Toggle label="Start rest automatically" checked={prefs.automaticRest} onChange={automaticRest => change({ automaticRest })} />
        <Toggle label="Continue when rest ends" checked={prefs.automaticAdvance} onChange={automaticAdvance => change({ automaticAdvance })} />
        <SectionTitle title="Reminders"><Bell size={19} /></SectionTitle>
        <Toggle label="Workout reminders" checked={prefs.reminders} onChange={reminder} />
        <p className="muted">Timed schedule entries can notify you while WRKT is open and your browser allows notifications.</p>
        {install && <div><Button icon={Download} onClick={install}>Install WRKT</Button></div>}
      </section>
      <section className="panel form-stack">
        <SectionTitle title="Workout feedback"><Headphones size={21} /></SectionTitle>
        <Toggle label="Mute audio" checked={prefs.muted} onChange={muted => change({ muted })} />
        <Field label={`Volume · ${Math.round(prefs.volume * 100)}%`}><input type="range" min="0" max="1" step="0.05" value={prefs.volume} onChange={event => change({ volume: Number(event.target.value) })} /></Field>
        <Toggle label="Voice guidance" checked={prefs.voice} onChange={voice => change({ voice })} />
        <Toggle label="Vibration feedback" checked={prefs.vibrate} onChange={vibrate => change({ vibrate })} />
        <details className="instructions-details"><summary>Individual sounds</summary><div className="form-stack">{Object.entries(soundLabels).map(([key, label]) => <Toggle key={key} label={label} checked={prefs.sounds[key]} onChange={enabled => change({ sounds: { ...prefs.sounds, [key]: enabled } })} />)}</div></details>
        <div><Button icon={Volume2} onClick={() => { unlockAudio(); setTimeout(() => feedback('restEnd', prefs, 'Rest complete.'), 180) }}>Preview feedback</Button></div>
      </section>
    </div>
    <ExportPanel />
    <ImageLibrary />
    <section className="panel form-stack">
      <SectionTitle title="Privacy"><ShieldCheck size={20} /></SectionTitle>
      <p className="muted">{user ? 'Delete your account and all records stored with it.' : 'Clear routines, workouts, measurements, and preferences saved in guest mode.'}</p>
      <div><Button variant="danger-outline" icon={Trash2} disabled={Boolean(user && !online) || (!user && Object.values(data).every(items => !items.length))} onClick={() => setModal(user ? 'delete' : 'clear')}>{user ? 'Delete account and data' : 'Clear guest data'}</Button></div>
    </section>
    {modal === 'auth' && <AuthDialog onClose={() => setModal('')} />}
    {modal === 'delete' && user && <DeleteAccount onClose={() => setModal('')} />}
    {modal === 'shares' && user && <SharedLinks onClose={() => setModal('')} />}
    {modal === 'clear' && <Confirm title="Clear guest data?" label="Clear all guest data" onClose={() => setModal('')} onConfirm={clearLocal}>This permanently removes WRKT’s guest records from this device.</Confirm>}
    {modal === 'signout' && <Confirm title="Sign out with pending changes?" label="Sign out" onClose={() => setModal('')} onConfirm={logout}>Changes will stay on this device and resume syncing when you sign back in.</Confirm>}
  </div>
}
