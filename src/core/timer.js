/** @typedef {'ready' | 'exercise' | 'activity' | 'rest' | 'rest-offer' | 'rest-done' | 'review'} TimerKind */
/** @typedef {{ kind: TimerKind, since: number, until?: number, duration?: number, stepKey?: string }} Timer */

/** @param {number} since @returns {Timer} */
export const idle = since => ({ kind: 'ready', since })
/** @param {Timer} timer */
export const isClock = timer => timer.kind === 'exercise' || timer.kind === 'rest'
/** @param {'exercise' | 'rest'} kind @param {number} now @param {number} ms @param {string} stepKey */
export const clock = (kind, now, ms, stepKey) => ({ kind, since: now, until: now + ms, duration: ms, stepKey })
/** @param {Timer} timer @param {number} now */
export const timeUsed = (timer, now) => Math.max(0, (isClock(timer) ? Math.min(now, timer.until) : now) - timer.since)
/** @param {{ timer: Timer, pausedAt: number | null }} session @param {number} now */
export const remaining = (session, now) => isClock(session.timer) ? Math.max(0, session.timer.until - (session.pausedAt ?? now)) : 0
