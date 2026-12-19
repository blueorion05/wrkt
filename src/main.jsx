import { Component, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, matchRoutes } from 'react-router'
import { Activity, ArrowDownToLine, ArrowRight, CalendarDays, ChevronDown, CircleUserRound, Cloud, Dumbbell, House, Layers3, LogIn, Radio, WifiOff } from 'lucide-react'
import { localDate, scheduled } from './core/calendar.js'
import { unlockAudio } from './core/feedback.js'
import { startSession } from './core/session.js'
import { workoutCount } from './core/model.js'
import { legacyRoute, routes, routinePath } from './core/routes.js'
import { DataProvider, useData } from './data/context.jsx'
import { configured, fetchSharedImage, readShare } from './data/firebase.js'
import { importPayload } from './data/sharing.js'
import { Button, Confirm, Dialog, Empty, ErrorMessage, IconButton, PageTitle, Photo } from './ui/components.jsx'
import { Home } from './views/Home.jsx'
import { Calendar, PlanEditor } from './views/Calendar.jsx'
import { Routines, RoutinePreview, StartDialog } from './views/Routines.jsx'
import { Exercises } from './views/Exercises.jsx'
import { ACTIVE_ID, useWakeLock, Workout, WorkoutSummary } from './views/Workout.jsx'
import { AuthDialog, Profile } from './views/Profile.jsx'
import { Progress } from './views/Progress.jsx'
import { trackInputViewport } from './ui/viewport.js'
import { trackInputModality } from './ui/interaction.js'
import { AppLink, useAppLocation, useAppNavigate } from './ui/routing.jsx'
import '@fontsource-variable/inter'
import '@fontsource-variable/manrope'
import './style.css'

const nav = [
  { key: '', name: 'Home', icon: House },
  { key: 'routines', name: 'Routines', icon: Layers3 },
  { key: 'exercises', name: 'Exercises', icon: Dumbbell },
  { key: 'progress', name: 'Progress', icon: Activity },
  { key: 'profile', name: 'Profile', icon: CircleUserRound },
]
const pages = { share: 'Shared routine', import: 'Shared routine', workout: 'Workout', 'not-found': 'Page not found' }
const pageName = page => nav.find(item => item.key === page)?.name ?? pages[page]

function Brand() {
  return <AppLink className="brand" to="/" aria-label="WRKT home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span><span>WRKT<span className="brand-period">.</span></span></AppLink>
}
function Navigation({ page, mobile = false }) {
  return <nav className={mobile ? 'mobile-nav' : 'desktop-nav'} aria-label={mobile ? 'Mobile navigation' : 'Primary navigation'}>{nav.map(({ key, name, icon: Icon }) => <AppLink to={`/${key}`} key={key} aria-current={page === key ? 'page' : undefined}><Icon size={20} strokeWidth={1.85} aria-hidden="true" /><span>{name}</span></AppLink>)}</nav>
}
function Shell({ page, onCalendar, authDialog, install, children }) {
  const { user, online, prefs, sync } = useData()
  const currentName = prefs.name || user?.displayName
  const label = pageName(page)
  const status = !online ? 'Offline' : !user ? 'Local mode' : sync === 'Synced to your account' ? 'Synced' : sync.replace(' to your account', '')
  return <div className="app-shell">
    <a href="#main-content" className="skip-link" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus() }}>Skip to content</a>
    <aside className="sidebar">
      <div className="sidebar-top"><Brand /><Navigation page={page} /></div>
      <div className="sidebar-bottom">
        {install && <button type="button" className="install-button" onClick={install}><ArrowDownToLine size={18} /> Install WRKT</button>}
        <div className="sidebar-account">
          <span className="sidebar-avatar">{currentName ? currentName[0].toUpperCase() : <CircleUserRound size={19} />}</span>
          <div className="sidebar-person"><strong>{currentName || (user ? 'Your account' : 'Guest mode')}</strong><small>{user ? 'Private account' : 'On this device'}</small></div>
          {user ? <AppLink to="/profile" className="icon-button" aria-label="Account settings"><ChevronDown size={18} /></AppLink>
            : configured && online ? <IconButton icon={LogIn} label="Sign in" onClick={authDialog} />
              : <AppLink to="/profile" className="icon-button" aria-label="Open guest profile"><LogIn size={18} /></AppLink>}
        </div>
      </div>
    </aside>
    <div className="main-frame">
      <header className="app-header"><div className="header-inner">
        <div className="mobile-brand"><Brand /></div>
        <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>{label}</strong></div>
        <div className="header-actions">
          <AppLink className="status-chip" to="/profile" aria-label={sync}>{!online ? <WifiOff size={15} /> : user ? <Cloud size={15} /> : <Radio size={15} />}<span>{status}</span></AppLink>
          <span className="header-divider" />
          <IconButton icon={CalendarDays} label="Open workout calendar" onClick={() => onCalendar(localDate())} />
          <AppLink className="header-avatar" to="/profile" aria-label="Open profile">{currentName ? currentName[0].toUpperCase() : <CircleUserRound size={22} strokeWidth={1.6} />}</AppLink>
        </div>
      </div></header>
      <main id="main-content" tabIndex={-1} className="main-content">{children}</main>
    </div>
    <Navigation page={page} mobile />
  </div>
}

function ImportView({ kind, raw }) {
  const { batch } = useData()
  const navigate = useAppNavigate()
  const [value, setValue] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let alive = true
    async function load() {
      setError(''); setValue(null)
      try {
        if (kind === 'import' && !raw) throw new Error('This routine link is missing its data.')
        const payload = kind === 'share' ? await readShare(raw) : JSON.parse(decodeURIComponent(raw))
        const imported = importPayload(payload, kind === 'share' ? id => fetchSharedImage(raw, id) : undefined)
        if (alive) setValue(imported)
      } catch (problem) { if (alive) setError(problem.message || 'Could not read this routine link.') }
    }
    load()
    return () => { alive = false }
  }, [kind, raw, retry])
  return <div className="flow">
    <PageTitle title={value?.routine.name ?? 'Shared routine'} actions={value && <Button icon={ArrowRight} variant="primary" disabled={busy} onClick={async () => {
      setBusy(true); setError('')
      try {
        const files = await Promise.all(value.media.map(photo => photo.load ? photo.load() : photo))
        await batch([{ kind: 'routine', id: value.routine.id, update: value.routine }, ...files.map(photo => ({ kind: 'media', id: photo.id, update: photo }))])
        navigate(routinePath(value.routine.id))
      } catch (problem) { setError(problem.message); setBusy(false) }
    }}>{busy ? 'Saving…' : 'Save a personal copy'}</Button>}>{value ? 'Import this routine to customize your own copy.' : undefined}</PageTitle>
    <ErrorMessage>{error}</ErrorMessage>{error && !value && <Button onClick={() => setRetry(value => value + 1)}>Try again</Button>}
    {!value && !error && <p role="status">Loading shared routine…</p>}
    {value?.routine.cover && <Photo reference={value.routine.cover} photos={value.media} alt="" className="routine-cover" />}
    {value && <RoutinePreview routine={value.routine} photos={value.media} />}
  </div>
}

function useInstall() {
  const [prompt, setPrompt] = useState(null)
  useEffect(() => {
    function available(event) { event.preventDefault(); setPrompt(event) }
    const installed = () => setPrompt(null)
    window.addEventListener('beforeinstallprompt', available)
    window.addEventListener('appinstalled', installed)
    return () => { window.removeEventListener('beforeinstallprompt', available); window.removeEventListener('appinstalled', installed) }
  }, [])
  return prompt ? async () => { await prompt.prompt(); setPrompt(null) } : null
}
function useToday() {
  const [today, setToday] = useState(localDate)
  useEffect(() => {
    const refresh = () => setToday(localDate())
    const timer = setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  return today
}
function useReminders(data, prefs, scope) {
  useEffect(() => {
    if (!prefs.reminders || !('Notification' in window) || Notification.permission !== 'granted') return
    async function check() {
      const now = new Date()
      const day = localDate(now)
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      for (const item of scheduled(data.plan, data.history, day).filter(entry => !entry.rest && entry.status === 'Planned' && entry.time === time)) {
        const key = `wrkt-reminder:${scope}`
        let fired = []
        try { fired = (JSON.parse(localStorage.getItem(key) || '[]')).filter(value => value.endsWith(day)) } catch { /* storage can be unavailable */ }
        if (fired.includes(item.key)) continue
        try {
          const options = { body: 'You have a workout on your schedule.', icon: '/icon-192.png', tag: item.key }
          const worker = await navigator.serviceWorker?.getRegistration()
          if (worker?.active) await worker.showNotification('Scheduled workout', options)
          else new Notification('Scheduled workout', options)
          localStorage.setItem(key, JSON.stringify([...fired, item.key]))
        } catch { /* Notifications can be denied while the app is running. */ }
      }
    }
    check()
    const timer = setInterval(check, 20000)
    return () => clearInterval(timer)
  }, [data, prefs.reminders, scope])
}

function App({ onAuthenticated }) {
  const { data, prefs, ready, localError, retrySync, scope, batch } = useData()
  const location = useAppLocation()
  const navigate = useAppNavigate()
  const [{ route, params }] = matchRoutes(routes, location)
  const { page, detail = params.id, subpage } = route
  const [calendar, setCalendar] = useState(null)
  const [plan, setPlan] = useState(null)
  const [starting, setStarting] = useState(null)
  const [replace, setReplace] = useState(null)
  const [historyId, setHistoryId] = useState(null)
  const setHistory = log => setHistoryId(log?.id ?? null)
  const history = data.history.find(log => log.id === historyId)
  const [authDialog, setAuthDialog] = useState(false)
  const install = useInstall()
  const active = data.active[0]
  const today = useToday()
  const openCalendar = useCallback(date => setCalendar(date ?? localDate()), [])
  const openSchedule = date => setPlan({ date })
  const onResume = () => { unlockAudio(); setStarting(null); setCalendar(null); navigate('/workout') }
  const onStart = (routine, planKey) => {
    if (active && active.routineId === routine.id) return onResume()
    if (active) setReplace({ routine, planKey })
    else setStarting({ routine, planKey })
  }
  useWakeLock(Boolean(ready && active && !active.pausedAt && active.timer.kind !== 'review' && page === 'workout'))
  useReminders(data, prefs, scope)
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme
    const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1c1e1d' : '#f8f8f5')
  }, [prefs.theme])
  useEffect(() => { document.title = `${pageName(page)} · WRKT` }, [page])
  async function createWorkout(mode) {
    unlockAudio()
    const session = startSession(starting.routine, Date.now(), { mode, date: today, automaticRest: prefs.automaticRest, automaticAdvance: prefs.automaticAdvance, plan: starting.planKey ?? null })
    await batch([{ kind: 'active', id: ACTIVE_ID, update: previous => {
      if (previous) throw new Error('Another workout is active. Resume it before starting a new one.')
      return session
    } }])
    onResume()
  }
  const backHome = () => navigate('/')
  if (!ready) return <div className="loading-screen"><Brand />{localError ? <><ErrorMessage>{localError}</ErrorMessage><Button onClick={retrySync}>Retry loading data</Button></> : <p role="status">Opening WRKT…</p>}</div>
  if (page === 'workout' && active) return <Workout key={`${scope}-${active.id}`} session={active} onExit={backHome} onSaved={log => { setHistory(log); backHome() }} />
  const raw = page === 'import' ? location.hash.match(/^#data=(.*)$/)?.[1] : detail

  return <Shell page={page} onCalendar={openCalendar} install={install} authDialog={() => setAuthDialog(true)}>
    <ErrorMessage>{localError}</ErrorMessage>
    {page === 'routines' ? <Routines route={detail} subpage={subpage} navigate={navigate} onStart={onStart} onSchedule={routineId => setPlan({ date: today, routineId })} />
      : page === 'exercises' ? <Exercises />
        : page === 'progress' ? <Progress route={detail} onHistory={setHistory} />
          : page === 'profile' ? <Profile install={install} />
            : page === 'share' || page === 'import' ? <ImportView key={`${page}:${raw}`} kind={page} raw={raw} />
              : page === 'workout' ? <Empty icon={Dumbbell} title="No active workout" action={<Button variant="primary" onClick={backHome}>Go home</Button>} />
                : page === 'not-found' ? <div className="flow"><PageTitle title="Page not found" /><AppLink className="button primary w-fit" to="/">Go home</AppLink></div>
                  : <Home today={today} onStart={onStart} onResume={onResume} onCalendar={openCalendar} onSchedule={openSchedule} onPlan={initial => setPlan({ initial })} onHistory={setHistory} />}
    {calendar && <Calendar value={calendar} onClose={() => setCalendar(null)} onStart={onStart} onAdd={openSchedule} onEdit={initial => setPlan({ initial })} onHistory={setHistory} />}
    {plan && <PlanEditor {...plan} onClose={() => setPlan(null)} />}
    {starting && <StartDialog routine={starting.routine} onClose={() => setStarting(null)} onStart={createWorkout} />}
    {replace && <Dialog title="You have an active workout" onClose={() => setReplace(null)} size="compact" actions={<>
        <Button onClick={() => setReplace({ ...replace, confirm: true })}>Discard current workout</Button><Button variant="primary" onClick={() => { setReplace(null); onResume() }}>Resume workout</Button>
      </>}>
      <p className="muted">Save or discard the current workout before starting {replace.routine.name}.</p>
    </Dialog>}
    {replace?.confirm && <Confirm title="Discard current workout?" label="Discard workout" onClose={() => setReplace(null)} onConfirm={async () => {
      await batch([{ kind: 'active', id: ACTIVE_ID, update: previous => previous?.id === active?.id ? null : undefined }])
      if (workoutCount(replace.routine)) setStarting({ routine: replace.routine, planKey: replace.planKey })
    }}>This removes the unfinished session and its results from your device.</Confirm>}
    {history && <WorkoutSummary key={history.id} log={history} onClose={() => setHistory(null)} />}
    {authDialog && <AuthDialog onClose={() => setAuthDialog(false)} onAuthenticated={onAuthenticated} />}
  </Shell>
}

function ScopedApp() {
  const { scope, ready, user, guestCount } = useData()
  const [checkMigration, setCheckMigration] = useState(false)
  const navigate = useAppNavigate()
  useEffect(() => {
    if (!checkMigration || !user || !ready) return
    setCheckMigration(false)
    if (guestCount) navigate('/profile')
  }, [checkMigration, user, ready, guestCount, navigate])
  return <App key={scope} onAuthenticated={() => setCheckMigration(true)} />
}

class ErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  render() {
    if (this.state.error) return <div className="loading-screen"><Brand /><h1>WRKT couldn’t open</h1><ErrorMessage>{this.state.error.message}</ErrorMessage><Button onClick={() => location.reload()}>Reload WRKT</Button></div>
    return this.props.children
  }
}
trackInputViewport()
trackInputModality()
const legacyURL = legacyRoute(window.location)
if (legacyURL) window.history.replaceState(window.history.state, '', legacyURL)
createRoot(document.getElementById('root')).render(<BrowserRouter><ErrorBoundary><DataProvider><ScopedApp /></DataProvider></ErrorBoundary></BrowserRouter>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => {
  navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Offline setup failed.', error))
})
