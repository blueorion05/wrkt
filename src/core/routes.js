export const routinePath = id => `/routines/${encodeURIComponent(id)}`

export const routes = [
  { path: '/', page: '' },
  { path: '/routines', page: 'routines' },
  { path: '/routines/new', page: 'routines', detail: 'new' },
  { path: '/routines/:id', page: 'routines' },
  { path: '/routines/:id/edit', page: 'routines', subpage: 'edit' },
  { path: '/exercises', page: 'exercises' },
  { path: '/progress', page: 'progress' },
  ...['history', 'performance', 'measurements'].map(detail => ({ path: `/progress/${detail}`, page: 'progress', detail })),
  { path: '/profile', page: 'profile' },
  { path: '/workout', page: 'workout' },
  { path: '/share/:id', page: 'share' },
  { path: '/import', page: 'import' },
  { path: '*', page: 'not-found' },
]

export function legacyRoute({ hash, search }) {
  const raw = hash.slice(1)
  if (!raw.startsWith('/') && !/^(routines|exercises|progress|profile|workout|share|import)(?:\/|$)/i.test(raw)) return null
  const path = raw.startsWith('/') ? raw : `/${raw}`
  if (path.startsWith('//') || path.includes('\\')) return null
  if (path.startsWith('/import/')) return `/import${search}#data=${path.slice('/import/'.length)}`
  const address = new URL(path, 'https://wrkt.invalid')
  const query = [search.slice(1), address.search.slice(1)].filter(Boolean).join('&')
  return `${address.pathname}${query ? `?${query}` : ''}${address.hash}`
}
