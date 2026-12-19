import { inRange, performance } from './progress.js'
import { summary } from './session.js'

function cell(value) {
  const raw = value == null ? '' : String(value)
  const safe = typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(raw) ? "'" + raw : raw
  return '"' + safe.replaceAll('"', '""') + '"'
}
const csv = (headers, rows) => [headers.map(cell).join(','), ...rows.map(row => headers.map(key => cell(row[key])).join(','))].join('\r\n') + '\r\n'
const timestamp = value => new Date(value).toISOString()

export function exportsFor(data, from = '', to = '') {
  const history = data.history.filter(log => inRange(log.date, from, to))
  const measurements = data.measurement.filter(entry => inRange(entry.date, from, to))
  const workout = history.map(log => {
    const stats = summary(log)
    return {
      workoutId: log.id, title: log.snapshot.name, localDate: log.date, startedAt: timestamp(log.startedAt), endedAt: timestamp(log.endedAt),
      elapsedSeconds: stats.elapsed / 1000, activeSeconds: stats.activeMs / 1000, restSeconds: stats.restMs / 1000,
      exercisesCompleted: stats.exercises, setsCompleted: stats.sets, totalActivities: stats.total, completionPercent: stats.percent,
    }
  })
  return {
    'workout-history': csv(['workoutId', 'title', 'localDate', 'startedAt', 'endedAt', 'elapsedSeconds', 'activeSeconds', 'restSeconds', 'exercisesCompleted', 'setsCompleted', 'totalActivities', 'completionPercent'], workout),
    'exercise-performance': csv(['workoutId', 'workout', 'date', 'completedAt', 'exerciseId', 'exercise', 'section', 'round', 'set', 'reps', 'seconds', 'weight', 'weightUnit', 'distance', 'distanceUnit', 'resistance', 'side', 'activeSeconds'], performance(history)),
    'body-measurements': csv(['id', 'date', 'type', 'value', 'unit', 'notes'], measurements),
    'workout-ratings': csv(['workoutId', 'date', 'effort', 'difficulty', 'notes'], history.filter(log => Object.values(log.rating).some(value => value != null && value !== '')).map(log => ({ workoutId: log.id, date: log.date, ...log.rating }))),
    'wrkt-backup': JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...data, history, measurement: measurements }, null, 2),
  }
}
export function downloadExport(name, contents) {
  const extension = name === 'wrkt-backup' ? 'json' : 'csv'
  const url = URL.createObjectURL(new Blob([contents], { type: extension === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: `${name}.${extension}` })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
