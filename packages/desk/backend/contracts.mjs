// 阶段 A 施工：共享常量与纯工具。
import { createHash, createHmac } from 'node:crypto'
import { stableStringify } from './core/util.js'

export const sha256 = (text) => createHash('sha256').update(text).digest('hex')
export const hmac = (key, text) => createHmac('sha256', key).update(text).digest('hex')
export const digestJSON = (value) => sha256(stableStringify(value))
export const argsCommitment = (key, kind, args) => hmac(key, stableStringify([kind, args]))

export const WORK_ACTIONS = Object.freeze([
  'workspace_list',
  'workspace_create',
  'workspace_read',
  'workspace_save',
  'workspace_set_status',
])
export const PRIVATE_ONLY_ACTIONS = Object.freeze(['workspace_list', 'workspace_create', 'workspace_read', 'workspace_save', 'workspace_set_status', 'noop'])

export const STATES = Object.freeze([
  'scheduled', 'offered', 'active', 'closing', 'closed',
  'cancelled', 'expired', 'declined', 'not_entered', 'blocked', 'unresolved',
])
export const TERMINAL = new Set(['closed', 'cancelled', 'expired', 'declined', 'not_entered', 'blocked'])
export const SOFT_REASONS = new Set(['incoming_letter', 'busy'])
export const STOP_REASONS = new Set([
  'incoming_letter', 'busy', 'revoked', 'expired', 'paused', 'ineligible',
  'clock', 'unresolved', 'process_lost', 'deadline', 'security', 'shutdown', 'stop',
])

// 结果判读：都是派生标签，不是证据来源；可同时出现多个。
export const OUTCOMES = Object.freeze([
  'noop', 'list_only', 'read_not_delivered', 'retrieved', 'historical_read',
  'created', 'continued_existing', 'revised_new', 'status_changed',
  'rejected', 'unchanged', 'commit_unknown', 'turn_failed', 'scheduler_failed',
  'not_entered', 'declined', 'enter_expired', 'unresolved_blocked', 'unhandled_text',
])

export function isInt(v) { return Number.isSafeInteger(v) }
export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)
}
export function assertNoExtraKeys(value, allowed) {
  return isPlainObject(value) && Object.keys(value).every((k) => allowed.includes(k))
}
export { stableStringify }
