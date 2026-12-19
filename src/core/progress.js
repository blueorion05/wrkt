import { addDays, dayDifference, formatDate, hasResults, moveMonth, occurs, scheduled, weekOf, weekday } from './calendar.js'
import { resultFor, sessionSteps, summary } from './session.js'
import { normalizedTarget } from './measurements.js'

export const inRange = (day, from, to) => (!from || day >= from) && (!to || day <= to)
export function performance(logs) {
  return logs.flatMap(log => sessionSteps(log).flatMap(step => {
    const result = resultFor(step, log.results[step.key])
    if (result?.status !== 'done') return []
    const target = normalizedTarget(step.mode, step.target)
    return [{
      workoutId: log.id, workout: log.snapshot.name, date: log.date, completedAt: new Date(result.at).toISOString(),
      exerciseId: step.exercise.id, exercise: step.exercise.name, section: step.section, round: step.round, set: step.set,
      stepKey: step.key, mode: step.mode, completion: result.completion, achievement: result.achievement,
      ...result.actual, activeSeconds: result.activeMs == null ? null : result.activeMs / 1000,
      plannedReps: target.reps, plannedSeconds: target.seconds, plannedDistance: target.distance,
      plannedDistanceUnit: target.distance == null ? null : target.distanceUnit,
    }]
  }))
}
export function totals(logs) {
  return logs.reduce((total, log) => {
    const stats = summary(log)
    return { workouts: total.workouts + Number(stats.sets > 0), completed: total.completed + Number(stats.percent === 100 && stats.sets === stats.total), elapsed: total.elapsed + stats.elapsed, exercises: total.exercises + stats.exercises, sets: total.sets + stats.sets }
  }, { workouts: 0, completed: 0, elapsed: 0, exercises: 0, sets: 0 })
}
export function monthlyActivity(logs, end) {
  return Array.from({ length: 6 }, (_, index) => {
    const day = moveMonth(end, index - 5)
    const last = addDays(moveMonth(day, 1), -1)
    return { label: formatDate(day, { month: 'short' }), value: logs.filter(log => hasResults(log) && inRange(log.date, day, last)).length }
  })
}
export function activitySeries(logs, today, weeks) {
  const start = weeks ? addDays(weekOf(today), -7 * (weeks - 1)) : addDays(today, -6)
  return Array.from({ length: weeks || 7 }, (_, index) => {
    const day = addDays(start, weeks ? index * 7 : index)
    const end = addDays(day, weeks ? 6 : 0)
    return { label: formatDate(day, weeks ? { month: 'short', day: 'numeric' } : { weekday: 'short' }), value: logs.filter(log => hasResults(log) && inRange(log.date, day, end)).length }
  })
}
export function plannedTotals(plans, logs, from, to) {
  if (from && from > to) return { planned: 0, completed: 0 }
  function count(plan) {
    if (plan.rest) return 0
    const start = !from || plan.date > from ? plan.date : from
    const end = plan.until && plan.until < to ? plan.until : to
    if (start > end) return 0
    if (plan.weekday === null) return Number(occurs(plan, plan.date) && inRange(plan.date, start, end) && plan.exceptions[plan.date] !== 'rescheduled')
    const first = addDays(start, (plan.weekday - weekday(start) + 7) % 7)
    if (first > end) return 0
    const moved = Object.entries(plan.exceptions).filter(([date, status]) => status === 'rescheduled' && inRange(date, start, end) && occurs(plan, date)).length
    return Math.floor(dayDifference(first, end) / 7) + 1 - moved
  }
  const planned = plans.reduce((sum, plan) => sum + count(plan), 0)
  const relevantDates = new Set(logs.filter(hasResults).map(log => log.plan ? log.plan.split(':').at(-1) : log.date))
  const completed = [...relevantDates].filter(day => inRange(day, from, to)).reduce((sum, day) =>
    sum + scheduled(plans, logs, day).filter(entry => !entry.rest && entry.status === 'Completed').length, 0)
  return { planned, completed }
}
