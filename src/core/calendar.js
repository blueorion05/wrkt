import { id, days } from './model.js'
import { summary } from './session.js'

const pad = number => String(number).padStart(2, '0')
export const localDate = (date = new Date()) => `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
export function asDate(value) {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(2000, 0, 1, 12)
  date.setFullYear(year, month - 1, day)
  return date
}
export function addDays(value, amount) {
  const date = asDate(value)
  date.setDate(date.getDate() + amount)
  return localDate(date)
}
export const weekday = value => (asDate(value).getDay() + 6) % 7
export function dayDifference(from, to) {
  const utcDay = value => {
    const [year, month, day] = value.split('-').map(Number)
    const date = new Date(0)
    date.setUTCFullYear(year, month - 1, day)
    return date.getTime() / 86400000
  }
  return utcDay(to) - utcDay(from)
}
export const weekOf = value => addDays(value, -weekday(value))
export const weekDates = value => days.map((_, index) => addDays(weekOf(value), index))
export function monthDates(value) {
  const date = asDate(value)
  const month = date.getMonth()
  date.setDate(1)
  const start = weekOf(localDate(date))
  date.setMonth(month + 1, 0)
  const end = addDays(localDate(date), 6 - weekday(localDate(date)))
  const dates = []
  for (let day = start; day <= end; day = addDays(day, 1)) dates.push(day)
  return dates
}
export function moveMonth(value, amount) {
  const date = asDate(value)
  date.setMonth(date.getMonth() + amount, 1)
  return localDate(date)
}
export const formatDate = (date, options = { month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat(undefined, options).format(typeof date === 'string' ? asDate(date) : date)
export const newPlan = (date, routineId = '') => ({ id: id(), routineId, date, weekday: null, time: '', rest: false, exceptions: {} })
export const planKey = (plan, date) => `${plan.id}:${date}`

export function occurs(plan, day) {
  if (plan.until && day > plan.until) return false
  return plan.weekday === null ? plan.date === day : day >= plan.date && weekday(day) === plan.weekday
}
export function scheduled(plans, histories, day) {
  const occurrences = plans.filter(plan => occurs(plan, day) && plan.exceptions[day] !== 'rescheduled')
    .sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id))
  const used = new Set()
  const byDay = histories.filter(log => log.date === day && hasResults(log))
  const completed = new Map()
  const isComplete = log => {
    if (!completed.has(log.id)) completed.set(log.id, summary(log).percent === 100)
    return completed.get(log.id)
  }
  const best = logs => logs.find(isComplete) ?? logs[0]
  const matched = new Map()
  for (const plan of occurrences) {
    const log = best(histories.filter(log => log.plan === planKey(plan, day) && hasResults(log)))
    if (log) {
      matched.set(plan.id, log)
      used.add(log.id)
    }
  }
  return occurrences.map(plan => {
    const key = planKey(plan, day)
    const log = matched.get(plan.id) ?? (!plan.rest && !plan.exceptions[day] ? best(byDay.filter(log => !log.plan && !used.has(log.id) && log.routineId === plan.routineId)) : null)
    if (log) used.add(log.id)
    const status = plan.rest ? 'Rest day' : log && isComplete(log) ? 'Completed'
      : plan.exceptions[day] === 'skipped' ? 'Skipped' : log ? 'Partially completed' : 'Planned'
    return { ...plan, key, day, log, status }
  })
}
export const hasResults = log => Object.values(log.results).some(result => result.status === 'done')

export function consistency(plans, logs, today) {
  let streak = 0
  let planned = 0
  let completed = 0
  const start = plans.reduce((first, plan) => plan.date < first ? plan.date : first, today)
  const earliest = start < addDays(today, -3660) ? addDays(today, -3660) : start
  let intact = true
  for (let day = today; day >= earliest; day = addDays(day, -1)) {
    const items = scheduled(plans, logs, day).filter(plan => !plan.rest)
    if (day >= weekOf(today)) {
      planned += items.length
      completed += items.filter(item => item.status === 'Completed').length
    }
    if (!intact || !items.length) continue
    if (items.every(item => item.status === 'Completed')) streak++
    else if (day < today) intact = false
  }
  for (let day = addDays(today, 1); day <= addDays(weekOf(today), 6); day = addDays(day, 1)) {
    const items = scheduled(plans, logs, day).filter(plan => !plan.rest)
    planned += items.length
    completed += items.filter(item => item.status === 'Completed').length
  }
  return { streak, planned, completed }
}
