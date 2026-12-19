// 身份模块的 IO 边界：逐行读出分类结果，再交给纯函数建表。认领规则只在 identity.js。
import fs from 'node:fs'
import path from 'node:path'
import { readLines } from './jsonl-stream.js'
import { buildIdentityTable, classifyRow, classifyTombstone } from './identity.js'

const FILE = 'self-experience.jsonl'
const TOMBSTONES = 'tombstones.jsonl'

export function readClassifiedRows(dir) {
  let fd
  try { fd = fs.openSync(path.join(dir, FILE), 'r') }
  catch (error) {
    if (error.code === 'ENOENT') return { rows: [], bad: 0 }
    const wrapped = new Error('经历文件读不出来（' + FILE + '）：' + String(error?.message || error))
    wrapped.code = 'EXPERIENCE_UNREADABLE'
    wrapped.cause = error
    throw wrapped
  }
  const rows = []
  let bad = 0
  let lineNumber = 0
  try {
    for (const line of readLines(fd)) {
      if (!line.text.trim()) continue
      let row
      try { row = JSON.parse(line.text) } catch { bad += 1; lineNumber += 1; continue }
      const one = classifyRow(row)
      if (!one.ok) bad += 1
      else rows.push({ ...one, line: lineNumber })
      lineNumber += 1
    }
  } finally { fs.closeSync(fd) }
  return { rows, bad }
}

export function readClassifiedTombstones(dir) {
  let raw
  try { raw = fs.readFileSync(path.join(dir, TOMBSTONES), 'utf8') }
  catch (error) {
    if (error.code === 'ENOENT') return { rows: [], bad: 0 }
    const wrapped = new Error('墓碑文件读不出来：' + String(error?.message || error))
    wrapped.code = 'TOMBSTONES_CORRUPT'
    wrapped.cause = error
    throw wrapped
  }
  const rows = []
  let bad = 0
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const one = classifyTombstone(JSON.parse(line))
      if (one.ok) rows.push(one.row)
      else bad += 1
    } catch { bad += 1 }
  }
  return { rows, bad }
}

export function readIdentityTable(dir, { skipBad = false, strictTombstones = false } = {}) {
  const records = readClassifiedRows(dir)
  const marks = readClassifiedTombstones(dir)
  if (records.bad && !skipBad) {
    const error = new Error('经历文件有 ' + records.bad + ' 行无法解析或不合格')
    error.code = 'EXPERIENCE_CORRUPT'
    error.bad = records.bad
    throw error
  }
  if (marks.bad && strictTombstones) {
    const error = new Error('墓碑文件有 ' + marks.bad + ' 行无法解析或不合格')
    error.code = 'TOMBSTONES_CORRUPT'
    error.bad = marks.bad
    throw error
  }
  const table = buildIdentityTable(records.rows, marks.rows)
  table.badRows = records.bad
  table.badTombstones = marks.bad
  return table
}

export const internals = { FILE, TOMBSTONES }
