// 阶段 A 施工：合成模型协议与严格解析。不接真实模型，不接受示例，不把错误当成 noop。
// 合法响应：{id, action, args}；action 为工作区工具名或显式 noop。
// 特殊标记用于测试失败路径：EMPTY_END / FREE_TEXT:... / INVALID / TIMEOUT / TRUNCATE / NO_RESPONSE / SEND_FAIL / WAIT。
import { WORK_ACTIONS, isPlainObject } from './contracts.mjs'

const HANDLE_RE = /^h[1-9][0-9]*_[1-9][0-9]*$/
const TOOL_SET = new Set(WORK_ACTIONS)

export const SYNTHETIC_MARKERS = Object.freeze([
  'EMPTY_END', 'TIMEOUT', 'TRUNCATE', 'NO_RESPONSE', 'SEND_FAIL', 'WAIT',
])

function validArgs(action, args) {
  if (!isPlainObject(args)) return false
  const keys = Object.keys(args)
  const only = (...allowed) => keys.every((k) => allowed.includes(k))
  if (action === 'workspace_list') return only('cursor') &&
    (args.cursor === undefined || (typeof args.cursor === 'string' && args.cursor.length > 0 && args.cursor.length <= 200))
  if (action === 'workspace_create') return only('title', 'text') &&
    typeof args.title === 'string' && args.title.length <= 200 &&
    typeof args.text === 'string' && Buffer.byteLength(args.text, 'utf8') <= 16 * 1024
  if (action === 'workspace_read') return only('handle', 'revision') &&
    typeof args.handle === 'string' && HANDLE_RE.test(args.handle) &&
    (args.revision === undefined || (Number.isSafeInteger(args.revision) && args.revision >= 1))
  if (action === 'workspace_save') return only('handle', 'text') &&
    typeof args.handle === 'string' && HANDLE_RE.test(args.handle) &&
    typeof args.text === 'string' && Buffer.byteLength(args.text, 'utf8') <= 16 * 1024
  if (action === 'workspace_set_status') return only('handle', 'status') &&
    typeof args.handle === 'string' && HANDLE_RE.test(args.handle) &&
    ['active', 'paused', 'done'].includes(args.status)
  return false
}

export function parseSynthetic(item) {
  if (typeof item === 'string') {
    if (item === 'EMPTY_END') return { kind: 'empty_end' }
    if (item === 'TIMEOUT') return { kind: 'timeout' }
    if (item === 'TRUNCATE' || item.startsWith('TRUNCATE:')) return { kind: 'truncated' }
    if (item === 'NO_RESPONSE') return { kind: 'no_response' }
    if (item === 'SEND_FAIL') return { kind: 'send_fail' }
    if (item === 'WAIT' || item.startsWith('WAIT:')) return { kind: 'wait' }
    if (item.startsWith('FREE_TEXT:')) return { kind: 'free_text' }
    if (item.startsWith('INVALID')) return { kind: 'invalid' }
    return { kind: 'free_text' }
  }
  if (!isPlainObject(item)) return { kind: 'invalid' }
  const keys = Object.keys(item)
  if (keys.some((k) => !['id', 'action', 'args'].includes(k))) return { kind: 'invalid' }
  if (typeof item.id !== 'string' || !item.id.length || item.id.length > 128) return { kind: 'invalid' }
  if (item.action === 'noop') {
    if (item.args !== undefined) return { kind: 'invalid' }
    return { kind: 'noop', id: item.id }
  }
  if (typeof item.action !== 'string' || !TOOL_SET.has(item.action)) return { kind: 'invalid' }
  const args = item.args === undefined ? {} : item.args
  if (!validArgs(item.action, args)) return { kind: 'invalid' }
  return { kind: 'call', id: item.id, action: item.action, args }
}

export function firstScreen() {
  return JSON.stringify({ system: 'stage-a-fixed', tools: null })
}
