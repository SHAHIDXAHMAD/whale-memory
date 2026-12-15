import { createHash, randomBytes } from 'node:crypto'

export const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex')

export const isPlainObject = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)

export const isInt = (v) => Number.isSafeInteger(v)

export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  const keys = Object.keys(v).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`
}

export const argsHash = (kind, args) => {
  const { operationId: _omit, ...rest } = args || {}
  return sha256(stableStringify([kind, rest]))
}

export const newItemId = () => `it_${randomBytes(8).toString('hex')}`

export const ITEM_ID_RE = /^it_[a-f0-9]{16}$/
export const OPERATION_ID_RE = /^[A-Za-z0-9_.:-]{8,128}$/

export const MAX_TITLE = 200
export const MAX_TEXT_BYTES = 16 * 1024
export const MAX_VERSIONS = 1000

// 标题：允许空、纯空白、首尾空白；上限按原始长度；原样保存，不 trim。
// 目录里的「未命名」占位由界面显示，不写回标题（下一版契约 2026-12-13）。
export function cleanTitle(v) {
  if (typeof v !== 'string') return null
  if (v.length > MAX_TITLE) return null
  return v
}

export function cleanText(v) {
  if (typeof v !== 'string') return null
  if (Buffer.byteLength(v, 'utf8') > MAX_TEXT_BYTES) return null
  return v
}

export function cleanOperationId(v) {
  if (typeof v !== 'string' || v === '__proto__' || !OPERATION_ID_RE.test(v)) return null
  return v
}

export function cleanItemId(v) {
  if (typeof v !== 'string' || !ITEM_ID_RE.test(v)) return null
  return v
}

export function jsonClone(v) {
  return JSON.parse(JSON.stringify(v))
}

