let pageLock

export function lockPageScroll() {
  const root = document.documentElement
  if (!pageLock) {
    const { scrollX: x, scrollY: y } = window
    pageLock = { x, y, path: location.pathname, count: 0 }
    root.style.setProperty('--locked-page-left', `${-x}px`)
    root.style.setProperty('--locked-page-top', `${-y}px`)
    root.setAttribute('data-scroll-locked', '')
  }
  const lock = pageLock
  lock.count += 1
  return () => {
    lock.count -= 1
    // A dialog can unmount in the same commit in which its replacement opens.
    if (lock.count === 0) queueMicrotask(() => {
      if (pageLock !== lock || lock.count) return
      pageLock = undefined
      root.removeAttribute('data-scroll-locked')
      root.style.removeProperty('--locked-page-left')
      root.style.removeProperty('--locked-page-top')
      const resume = location.pathname === lock.path
      window.scrollTo({ left: resume ? lock.x : 0, top: resume ? lock.y : 0, behavior: 'instant' })
    })
  }
}

export function trackInputModality() {
  const root = document.documentElement
  document.addEventListener('pointerdown', () => { root.dataset.inputModality = 'pointer' }, true)
  document.addEventListener('keydown', event => {
    if (!event.metaKey && !event.altKey && !event.ctrlKey) root.dataset.inputModality = 'keyboard'
  }, true)
}
