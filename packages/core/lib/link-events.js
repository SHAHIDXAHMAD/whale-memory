// 事后联想：她后来才发现两件事有关，亲手把它们连起来
// 一行一个 { from, to, at, day, reason }，只追加。不按相似度自动连；不写理由不连
// 和出处（then.refs）的区别：出处是写下这条时就知道的依据；联想是写下之后才发现的关系
import { createLog, stamp } from './event-log.js'
import { before } from './as-of.js'
import { readView, sealedSwitch, dropMarked } from './visibility.js'
import { isExperienceKey } from './identity.js'

// 一行算不算合格的联想事件。文件和 SQLite 两个容器用同一条判据，坏行的口径才一致
export const isValid = (r) => Boolean(r && isExperienceKey(r.from) && isExperienceKey(r.to) && r.reason)
const log = createLog('link-events.jsonl', { valid: isValid })
export const eventsFile = log.eventsFile
// 默认视图（0.43 起）：两端有一端是现在封存着的经历，这条联想就不出现；封存日志有坏行时抛 SEAL_EVENTS_CORRUPT。
// 备份、计坏行、迁移这类要看全量的：{ includeSealed: true, reason: '…' }
export function readAll(memDir, opts = {}) {
  return readView(memDir, () => log.readAll(memDir), { ...opts, kind: 'linkLog' })
}
export const internals = { FILE: log.FILE, link: null }

// 同一对经历（不分方向）只连一次；重复提交是 noop
function linkWithKeys(memDir, { from, to, reason, fromKeys = [from], toKeys = [to] }, opts = {}) {
  if (!isExperienceKey(from) || !isExperienceKey(to)) throw Object.assign(new Error('Need valid experience ids'), { code: 'INVALID_EXPERIENCE_KEY' })
  if (String(from) === String(to)) throw Object.assign(new Error('Cannot link an experience to itself.（不能把一件事和它自己连起来。）'), { code: 'INVALID_INPUT' })
  const A = new Set(fromKeys)
  const B = new Set(toKeys)
  const samePair = (r) => (A.has(r.from) && B.has(r.to)) || (A.has(r.to) && B.has(r.from))
  return log.decide(memDir, (rows) => rows.some(samePair)
    ? null
    : { from: String(from), to: String(to), ...stamp(), reason: String(reason) }, opts)
}
internals.link = linkWithKeys

export function link(memDir, { from, to, reason }, opts = {}) {
  const res = linkWithKeys(memDir, { from, to, reason }, opts)
  if (res.noop) return { ok: true, noop: true }
  return { ok: true, noop: false, from, to, at: res.row.at }
}

// 每条经历连着哪些：不分方向，两头都能看到；until 用于翻回那天
// 默认视图同 readAll
export function linksByExp(memDir, { until = null, includeSealed = false, reason } = {}) {
  return readView(memDir, () => linksRows(log.readAll(memDir).rows, { until, includeSealed: true }), { includeSealed, reason, kind: 'linkMap' })
}

// 同上，但输入是已经读出来的行（不碰文件）：SQLite 后端走这里。
// 输入应来自默认视图；带 sealed 标记的行直接丢掉（includeSealed: true 时不丢）
export function linksRows(rows, { until = null, includeSealed } = {}) {
  const keepSealed = sealedSwitch(includeSealed)
  const map = new Map()
  const push = (id, other, r) => map.set(id, [...(map.get(id) || []), { other, reason: r.reason, at: r.at, day: r.day }])
  for (const r of (keepSealed ? rows : dropMarked(rows))) {
    if (!before(r, until)) continue
    push(r.from, r.to, r)
    push(r.to, r.from, r)
  }
  return map
}
