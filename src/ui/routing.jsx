import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router'
import { legacyRoute } from '../core/routes.js'

const canLeave = () => window.dispatchEvent(new Event('wrkt:before-route', { cancelable: true }))

export function AppLink({ to, onClick, ...props }) {
  const { pathname } = useLocation()
  return <Link to={to} {...props} onClick={event => {
    onClick?.(event)
    const modified = event.metaKey || event.ctrlKey || event.altKey || event.shiftKey
    const sameTab = !props.target || props.target === '_self'
    if (!event.defaultPrevented && !modified && event.button === 0 && sameTab && to !== pathname && !canLeave()) event.preventDefault()
  }} />
}

export function useAppNavigate() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  return useCallback((to, options) => {
    if (to === pathname || canLeave()) navigate(to, options)
  }, [navigate, pathname])
}

export function useAppLocation() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const navigate = useNavigate()
  const [shown, setShown] = useState(location)
  // BrowserRouter stores an index on each entry so a canceled traversal can be reversed without losing forward history.
  const index = useRef(window.history.state?.idx)
  const restoring = useRef(false)

  useLayoutEffect(() => {
    const nextIndex = window.history.state?.idx
    const changedPage = location.pathname !== shown.pathname
    const legacy = legacyRoute(location)
    if (!restoring.current && navigationType === 'POP' && (changedPage || legacy) &&
      Number.isInteger(nextIndex) && Number.isInteger(index.current) && nextIndex !== index.current && !canLeave()) {
      restoring.current = true
      navigate(index.current - nextIndex)
      return
    }
    restoring.current = false
    index.current = nextIndex
    if (legacy) {
      navigate(legacy, { replace: true })
      return
    }
    if (changedPage) window.scrollTo(0, 0)
    setShown(location)
  }, [location, navigate, navigationType, shown.pathname])

  return shown
}
