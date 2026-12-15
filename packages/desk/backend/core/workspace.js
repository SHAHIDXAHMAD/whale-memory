import { CODES, fail, ok } from './codes.js'
import {
  argsHash,
  cleanItemId,
  cleanOperationId,
  cleanText,
  cleanTitle,
  isInt,
  MAX_VERSIONS,
  newItemId,
} from './util.js'

const ACTIVE = 'active'
const PAUSED = 'paused'
const DONE = 'done'
const STATUSES = new Set([ACTIVE, PAUSED, DONE])

// 回执只存重建成功响应所需的最小字段，不存落笔时刻（再返修 2026-12-13）。
function rebuild(kind, data) {
  const base = { itemId: data.itemId, revision: data.revision, version: data.version, status: data.status }
  if (kind === 'workspace_save') return ok({ ...base, unchanged: data.unchanged })
  return ok(base)
}

function receipt(state, kind, args, operationId) {
  if(!Object.hasOwn(state.receipts, operationId)) return undefined
  const hit = state.receipts[operationId]
  if (!hit) return undefined
  if (hit.kind !== kind || hit.argsHash !== argsHash(kind, args)) {
    return { response: fail(CODES.operationConflict), dirty: false }
  }
  return { response: rebuild(kind, hit.data), dirty: false }
}

function remember(state, kind, args, operationId, data) {
  state.receipts[operationId] = { kind, argsHash: argsHash(kind, args), data }
}

const head = (item) => item.versions[item.versions.length - 1]

export function list(state) {
  const items = Object.entries(state.items)
    .sort((a, b) => a[1].seq - b[1].seq || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([itemId, it]) => ({
      itemId,
      title: it.title,
      status: it.status,
      revision: head(it).revision,
      version: it.version,
    }))
  return ok({ items })
}

export function create(state, args) {
  const title = cleanTitle(args.title)
  const text = cleanText(args.text)
  const operationId = cleanOperationId(args.operationId)
  if (title === null || text === null || operationId === null) {
    return { response: fail(CODES.invalid), dirty: false }
  }
  const replay = receipt(state, 'workspace_create', args, operationId)
  if (replay) return replay

  const itemId = newItemId()
  const seq = state.nextSeq
  state.nextSeq += 1
  state.items[itemId] = {
    title,
    status: ACTIVE,
    version: 1,
    seq,
    versions: [{ revision: 1, text, operationId }],
  }
  const data = { itemId, revision: 1, version: 1, status: ACTIVE }
  remember(state, 'workspace_create', args, operationId, data)
  return { response: rebuild('workspace_create', data), dirty: true }
}

export function read(state, args, { readHead }) {
  const itemId = cleanItemId(args.itemId)
  if (itemId === null) return fail(CODES.invalid)
  const item = state.items[itemId]
  if (!item) return fail(CODES.notFound)

  const current = head(item)
  let row = current
  if (args.revision !== undefined) {
    if (!isInt(args.revision) || args.revision < 1) return fail(CODES.invalid)
    const found = item.versions.find((v) => v.revision === args.revision)
    if (!found) return fail(CODES.notFound)
    row = found
  }
  // 读凭证同时绑定作品、正文 revision、并发 version 与这次机会（readHead 本身是实例内存）。
  // 暂停/完成中读不算"读过当前稿"，也就不授予写凭证。
  if (row.revision === current.revision && item.status === ACTIVE) {
    readHead.set(itemId, { revision: current.revision, version: item.version })
  } else {
    readHead.delete(itemId)
  }

  return ok({
    itemId,
    title: item.title,
    text: row.text,
    status: item.status,
    revision: row.revision,
    headRevision: current.revision,
    version: item.version,
  })
}

export function save(state, args, { readHead }) {
  const itemId = cleanItemId(args.itemId)
  const text = cleanText(args.text)
  const operationId = cleanOperationId(args.operationId)
  if (itemId === null || text === null || operationId === null) return fail(CODES.invalid)
  if (!isInt(args.baseRevision) || args.baseRevision < 1) return fail(CODES.invalid)
  if (!isInt(args.baseVersion) || args.baseVersion < 1) return fail(CODES.invalid)

  const item = state.items[itemId]
  if (!item) {
    const replay = receipt(state, 'workspace_save', args, operationId)
    if (replay) return replay.response
    return { response: fail(CODES.notFound), dirty: false }
  }
  const replay = receipt(state, 'workspace_save', args, operationId)
  if (replay) return replay

  if (item.status !== ACTIVE) return { response: fail(CODES.inactive), dirty: false }
  if (args.baseVersion !== item.version) return { response: fail(CODES.conflict), dirty: false }
  const current = head(item)
  if (args.baseRevision !== current.revision) {
    return { response: fail(CODES.conflict), dirty: false }
  }
  const mark = readHead.get(itemId)
  if (!mark || mark.revision !== current.revision || mark.version !== item.version) {
    return { response: fail(CODES.readRequired), dirty: false }
  }
  if (text === current.text) {
    const data = {
      itemId,
      revision: current.revision,
      version: item.version,
      status: item.status,
      unchanged: true,
    }
    remember(state, 'workspace_save', args, operationId, data)
    return { response: rebuild('workspace_save', data), dirty: true }
  }
  if (item.versions.length >= MAX_VERSIONS) return { response: fail(CODES.invalid), dirty: false }

  const next = { revision: current.revision + 1, text, operationId }
  item.versions.push(next)
  item.version += 1
  readHead.delete(itemId)
  const data = {
    itemId,
    revision: next.revision,
    version: item.version,
    status: item.status,
    unchanged: false,
  }
  remember(state, 'workspace_save', args, operationId, data)
  return { response: rebuild('workspace_save', data), dirty: true }
}

export function setStatus(state, args, { readHead }) {
  const itemId = cleanItemId(args.itemId)
  const operationId = cleanOperationId(args.operationId)
  if (itemId === null || operationId === null) return fail(CODES.invalid)
  if (!isInt(args.baseVersion) || args.baseVersion < 1) return fail(CODES.invalid)
  if (typeof args.status !== 'string' || !STATUSES.has(args.status)) return fail(CODES.invalid)

  const item = state.items[itemId]
  if (!item) {
    const replay = receipt(state, 'workspace_set_status', args, operationId)
    if (replay) return replay.response
    return { response: fail(CODES.notFound), dirty: false }
  }
  const replay = receipt(state, 'workspace_set_status', args, operationId)
  if (replay) return replay

  if (args.baseVersion !== item.version) return { response: fail(CODES.conflict), dirty: false }

  const from = item.status
  const to = args.status
  const legal =
    (from === ACTIVE && (to === PAUSED || to === DONE)) ||
    ((from === PAUSED || from === DONE) && to === ACTIVE)
  if (!legal) return { response: fail(CODES.invalid), dirty: false }

  item.status = to
  item.version += 1
  readHead.delete(itemId)
  const data = { itemId, revision: head(item).revision, version: item.version, status: to }
  remember(state, 'workspace_set_status', args, operationId, data)
  return { response: rebuild('workspace_set_status', data), dirty: true }
}
