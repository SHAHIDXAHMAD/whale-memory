// 经历的身份：当前 id、旧格式推出来的 id、0.10.0 之前的旧 id，以及能不能安全认领。
// 叶子模块：只读 self-experience.jsonl 与 tombstones.jsonl，不 import 任何事件模块或 self-experience，
// 所以可见性判断（visibility.js）和各个事件模块都能单独引入它，不会绕成循环依赖。
// 认领规则与 self-experience.js 的 normalize + identifyRaw 逐条相同（tests/seal-identity.test.mjs 核这一点）。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { readLines } from './jsonl-stream.js'
import { isImaginedRow } from './imagined-mark.js'

const FILE = 'self-experience.jsonl'

// 旧格式没有 id：用「时间 + 正文指纹」生成，避免同一分钟的多条记录撞成同一个身份
// 只用记录里的内容生成，每次读取都得到同一个 id；没有 at 的旧记录用 noat 代替时间
export function legacyId(r) {
  const stamp = r.at ? String(r.at).replace(/\D/g, '').slice(0, 14) : 'noat'
  const body = String(r.text || '') + '\u0000' + String(r.thought || '') + '\u0000' + String(r.at || '')
  const fp = crypto.createHash('sha1').update(body).digest('hex').slice(0, 8)
  return 'exp_legacy_' + stamp + '_' + fp
}

// 0.10.0 之前的旧 id：只到分钟、不带指纹。那时写下的后记和想起事件挂在这个 id 上
// 没有 at 的记录当时用的是 Date.now()，每次都不同，那些事件已无从对上
export function preV010Id(r) {
  return r.at ? 'exp_legacy_' + String(r.at).replace(/\D/g, '').slice(0, 12) : ''
}

// 擦除后留下的"共用旧 id"：墓碑里记着（ambiguousIds），这些旧 id 上的事件不归任何人
export function ambiguousLegacyIds(dir) {
  const out = new Set()
  let raw
  try {
    raw = fs.readFileSync(path.join(dir, 'tombstones.jsonl'), 'utf8')
  } catch {
    return out
  }
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    let row
    try { row = JSON.parse(line) } catch { continue }
    if (row && Array.isArray(row.ambiguousIds)) for (const id of row.ambiguousIds) out.add(String(id))
  }
  return out
}

/**
 * 一行原始记录的身份（只取身份要的几样，不留正文）：和 self-experience.js 的 normalize 同一套推法——
 * 新格式（then 对象）用自己的 id / formerId；旧格式（正文在顶层 text）用推出来的 id 与 0.10.0 之前的旧 id。
 * 两种格式都保留记录行里自带的旧式封存标记（sealed）。没有正文的行返回 null（读经历时也不产生经历）。
 */
export function identityOf(r) {
  if (!r || typeof r !== 'object') return null
  if (r.then && typeof r.then === 'object') {
    if (!r.then.text) return null
    return { id: r.id, formerId: r.formerId || '', sealed: Boolean(r.sealed) }
  }
  if (!String(r.text || '')) return null
  return { id: r.id || legacyId(r), formerId: r.id ? '' : preV010Id(r), sealed: Boolean(r.sealed) }
}

/**
 * 身份列表 → 认领旧 id（与 identifyRaw 的 owners / explicit 规则逐条相同，再剔掉墓碑里的歧义旧 id）。
 * 输入是 identityOf 的结果（已经去掉 null）。
 */
export function claimIdentities(list, ambiguous = new Set()) {
  const explicit = new Set(list.filter((r) => !r.formerId).map((r) => r.id))
  const owners = new Map()
  for (const r of list) if (r.formerId) owners.set(r.formerId, (owners.get(r.formerId) || 0) + 1)
  return list.map((r) => ({
    id: r.id,
    formerId: r.formerId && owners.get(r.formerId) === 1 && !explicit.has(r.formerId) && !ambiguous.has(String(r.formerId)) ? r.formerId : '',
    sealed: r.sealed
  }))
}

/** 原始记录行 → 身份列表 [{ id, formerId, sealed }] */
export function identityRows(rawRows, ambiguous = new Set()) {
  const list = []
  for (const r of rawRows || []) {
    const one = identityOf(r)
    if (one) list.push(one)
  }
  return claimIdentities(list, ambiguous)
}

/**
 * 读经历文件里每条经历的身份。逐行读，只留身份要的几样（不暂存正文）。
 * 坏行、想象抽屉的行：身份不完整（那一行可能正是封存着的经历，或者是旧 id 与当前 id 的对应），
 * 默认视图不能拿不完整的身份当真，所以抛 EXPERIENCE_CORRUPT（和读经历的 fail closed 同一口径）；
 * 文件读不出来抛 EXPERIENCE_UNREADABLE。
 */
// skipBad：只给「多挡一些也无妨」的写入口用（见 visibility.hiddenAmong）；默认视图不传
export function readIdentities(dir, { skipBad = false } = {}) {
  let fd
  try {
    fd = fs.openSync(path.join(dir, FILE), 'r')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    const wrapped = new Error('经历文件读不出来（' + FILE + '）：' + String(error && error.message ? error.message : error))
    wrapped.code = 'EXPERIENCE_UNREADABLE'
    wrapped.cause = error
    throw wrapped
  }
  const list = []
  let bad = 0
  try {
    for (const line of readLines(fd)) {
      if (!line.text.trim()) continue
      let row
      try { row = JSON.parse(line.text) } catch { bad += 1; continue }
      if (isImaginedRow(row)) { bad += 1; continue }
      const one = identityOf(row)
      if (one) list.push(one)
    }
  } finally {
    fs.closeSync(fd)
  }
  if (bad > 0 && !skipBad) {
    const error = new Error('经历文件有 ' + bad + ' 行无法解析：认不全经历的身份（封存的、旧 id 的对应可能正在坏行里），默认视图拒绝读取（先备份再修复）。')
    error.code = 'EXPERIENCE_CORRUPT'
    error.bad = bad
    throw error
  }
  return claimIdentities(list, ambiguousLegacyIds(dir))
}
