const editable = 'textarea:not([readonly]), input:not([readonly]):is([type="text"], [type="search"], [type="email"], [type="password"], [type="number"], [type="url"], [type="tel"], :not([type]))'

export function trackInputViewport() {
  const viewport = window.visualViewport
  if (!viewport) return
  const root = document.documentElement
  let width = root.clientWidth
  let fullHeight = viewport.height
  let previousHeight = viewport.height
  let keyboard = false
  let focusChanged = false
  let frame
  let revealFrame

  function update() {
    const field = document.activeElement
    const focused = field?.matches(editable)
    const unzoomed = Math.abs(viewport.scale - 1) < 0.02
    if (root.clientWidth !== width && unzoomed) {
      width = root.clientWidth
      fullHeight = Math.max(viewport.height, window.innerHeight)
    }
    if (unzoomed) fullHeight = Math.max(fullHeight, viewport.height)
    const wasOpen = keyboard
    const height = viewport.height
    keyboard = unzoomed && (focused || wasOpen) && Math.max(fullHeight, root.clientHeight) - height > 100
    const shouldReveal = focused && (!wasOpen || focusChanged || height < previousHeight - 1)
    previousHeight = height
    focusChanged = false
    root.toggleAttribute('data-keyboard-open', keyboard)
    if (!keyboard) {
      cancelAnimationFrame(revealFrame)
      root.style.removeProperty('--visible-height')
      root.style.removeProperty('--visible-top')
      return
    }
    root.style.setProperty('--visible-height', `${height}px`)
    root.style.setProperty('--visible-top', `${viewport.offsetTop}px`)
    // A pan can move the visual viewport. Only focus and keyboard resizing should reveal a field.
    if (shouldReveal && field.closest('.dialog-body')) {
      cancelAnimationFrame(revealFrame)
      revealFrame = requestAnimationFrame(() => reveal(field))
    }
  }

  function reveal(field) {
    if (document.activeElement !== field || !root.hasAttribute('data-keyboard-open')) return
    const body = field.closest('.dialog-body')
    if (!body) return
    const bounds = body.getBoundingClientRect()
    const top = Math.max(viewport.offsetTop, bounds.top) + 8
    const bottom = Math.min(viewport.offsetTop + viewport.height, bounds.bottom) - 8
    const rect = field.getBoundingClientRect()
    const distance = rect.top < top || rect.height > bottom - top ? rect.top - top : Math.max(0, rect.bottom - bottom)
    if (Math.abs(distance) < 2) return
    body.scrollBy({ top: distance, behavior: 'instant' })
  }

  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(update)
  }
  viewport.addEventListener('resize', schedule)
  viewport.addEventListener('scroll', schedule)
  window.addEventListener('resize', schedule)
  document.addEventListener('focusin', () => { focusChanged = true; schedule() })
  document.addEventListener('focusout', schedule)
}
