export const primaryMetric = { reps: 'reps', duration: 'seconds', distance: 'distance', manual: null }
export const metricLimits = { reps: 100000, seconds: 86400, distance: 10000000, weight: 100000 }
export const extraMetricNames = ['reps', 'seconds', 'distance']
const oldDefaults = { reps: 10, seconds: 30, distance: 100 }

export function configuredMetrics(mode, target) {
  const primary = primaryMetric[mode]
  const extras = target.extraMetrics ?? extraMetricNames.filter(key =>
    target[key] != null && target[key] !== oldDefaults[key])
  return extraMetricNames.filter(key => key === primary || extras.includes(key))
}

export function normalizedTarget(mode, target) {
  const enabled = configuredMetrics(mode, target)
  return {
    ...target,
    ...Object.fromEntries(extraMetricNames.filter(key => !enabled.includes(key)).map(key => [key, null])),
    extraMetrics: enabled.filter(key => key !== primaryMetric[mode]),
  }
}

export function changeActivityMode(activity, mode, defaults) {
  return {
    ...activity, mode, sets: activity.sets.map(target => {
      const explicit = target.extraMetrics ?? []
      const primary = primaryMetric[mode]
      const fields = Object.fromEntries(extraMetricNames.map(key => {
        if (key === primary) return [key, explicit.includes(key) ? target[key] ?? defaults[key] : defaults[key]]
        return [key, explicit.includes(key) ? target[key] : null]
      }))
      return { ...target, ...fields, extraMetrics: explicit.filter(key => key !== primary) }
    }),
  }
}

export function actualValues(step, saved, { legacy = false } = {}) {
  const target = step.target
  const enabled = legacy && !target.extraMetrics ? [primaryMetric[step.mode]] : configuredMetrics(step.mode, target)
  const result = {}
  for (const key of extraMetricNames) {
    const explicitLegacy = legacy && saved?.[key] != null && saved[key] !== target[key]
    result[key] = enabled.includes(key) || explicitLegacy ? saved?.[key] ?? null : null
  }
  result.weight = target.weight != null || legacy ? saved?.weight ?? null : null
  return {
    ...result, weightUnit: result.weight == null ? null : saved?.weightUnit ?? target.weightUnit,
    distanceUnit: result.distance == null ? null : saved?.distanceUnit ?? target.distanceUnit,
    resistance: saved?.resistance || '', side: saved?.side ?? target.side,
    sideBasis: saved?.sideBasis ?? target.sideBasis,
  }
}

export function validateActual(step, patch) {
  const configured = configuredMetrics(step.mode, step.target)
  const results = {}
  for (const key of [...configured, ...(step.target.weight == null ? [] : ['weight'])]) {
    if (!Object.hasOwn(patch ?? {}, key)) continue
    const value = patch[key]
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > metricLimits[key] || (key === 'reps' && !Number.isInteger(value)))) {
      throw new Error('Enter a valid result within the field limits.')
    }
    results[key] = value
  }
  return results
}

export function sideText(value) {
  if (value.side === 'both') return value.sideBasis === 'combined' ? 'Both sides combined' : 'Both sides (scope unspecified)'
  return value.side ? `${value.side === 'left' ? 'Left' : 'Right'} side` : ''
}

export function measurementText(value, mode) {
  const parts = {
    reps: value.reps != null ? `${value.reps} reps` : '',
    seconds: value.seconds != null ? `${Math.round(value.seconds * 1000) / 1000}s` : '',
    distance: value.distance != null && value.distanceUnit ? `${value.distance} ${value.distanceUnit}` : '',
  }
  const metrics = [primaryMetric[mode], ...extraMetricNames.filter(key => key !== primaryMetric[mode])]
  return [...metrics.map(key => parts[key]), value.weight != null && value.weightUnit && `${value.weight} ${value.weightUnit}`, value.resistance, sideText(value)].filter(Boolean).join(' · ')
}
