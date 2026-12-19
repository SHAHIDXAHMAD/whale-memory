import fs from 'node:fs'
import path from 'node:path'
import { classifyRow } from '../../packages/core/lib/identity.js'
import { openDatabase, readRecords, readEvents, writeSources, sourceVersions, KIND_NAMES, DB_FILE } from '../../packages/core/lib/sqlite-store.js'
import { withWriteLock } from '../../packages/core/lib/file-lock.js'
import * as laterEvents from '../../packages/core/lib/later-events.js'
import * as sealEvents from '../../packages/core/lib/seal-events.js'
import * as recallEvents from '../../packages/core/lib/recall-events.js'
import * as unfinishedEvents from '../../packages/core/lib/unfinished-events.js'
import * as linkEvents from '../../packages/core/lib/link-events.js'
import * as chapterEvents from '../../packages/core/lib/chapter-events.js'

const readers = { later: laterEvents, seal: sealEvents, recall: recallEvents, unfinished: unfinishedEvents, link: linkEvents, chapter: chapterEvents }

// 审23-阻断3：两侧（JSONL 与库）都必须零坏行，才允许逐行比较。
// 以前只看库那一侧的 bad：JSONL 多出坏行时被跳过，剩下的行和库一样，就会把库签成新鲜，随后 file 拒读、sqlite 照常返回。
function same(label, file, store) {
  if (file.bad) throw Object.assign(new Error(label + '：JSONL 有 ' + file.bad + ' 行坏行，不能重签'), { code: 'RESIGN_BAD_LINES' })
  if (store.bad) throw Object.assign(new Error(label + '：库里有 ' + store.bad + ' 行坏行，不能重签'), { code: 'RESIGN_BAD_LINES' })
  if (file.rows.length !== store.rows.length) throw new Error(label + ' 条数不一致，不能重签')
  for (let i = 0; i < file.rows.length; i += 1) {
    if (JSON.stringify(file.rows[i]) !== JSON.stringify(store.rows[i])) throw new Error(label + ' 第 ' + (i + 1) + ' 行不一致，不能重签')
  }
}

// 经历文件按行读：解析不了、或不是合格经历行的都算坏行（和库里 readRecords 的判据 classifyRow 对齐，想象抽屉的行也算坏）
function readFileRecords(dir) {
  let raw = ''
  try { raw = fs.readFileSync(path.join(dir, 'self-experience.jsonl'), 'utf8') } catch (error) {
    if (error?.code === 'ENOENT') return { rows: [], bad: 0 }
    throw error
  }
  const rows = []
  let bad = 0
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const row = JSON.parse(line)
      if (classifyRow(row).ok) rows.push(row)
      else bad += 1
    } catch { bad += 1 }
  }
  return { rows, bad }
}

function compare(db, dir, suffix = '') {
  same('经历' + suffix, readFileRecords(dir), readRecords(db))
  for (const kind of KIND_NAMES) {
    const got = readers[kind].readAll(dir, { includeSealed: true, reason: 'resign-storage' })
    same(kind + ' 事件' + suffix, got, readEvents(db, kind))
  }
}

export async function resignStorage(dir, { write = false } = {}) {
  const db = openDatabase(dir, { readOnly: true })
  if (!db) throw new Error('没有 memory.sqlite，不能重签')
  const backup = path.join(dir, '.' + DB_FILE + '.resign-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid)
  try {
    compare(db, dir)
    if (!write) return { ok: true, write: false }
    // 先打一份一致的数据库备份，再只更新 sources；记录和事件一个字节不改。
    db.prepare('VACUUM INTO ?').run(backup)
  } finally {
    try { db.close() } catch { }
  }
  return withWriteLock(dir, () => {
    const target = openDatabase(dir, { readOnly: false })
    try {
      target.exec('BEGIN IMMEDIATE')
      try {
        // VACUUM 与拿锁之间也不能放过变化：在写事务里再逐行核一次。
        compare(target, dir, '（重签前复核）')
        writeSources(target, sourceVersions(dir))
        target.exec('COMMIT')
        return { ok: true, write: true, backup }
      } catch (error) {
        try { target.exec('ROLLBACK') } catch { }
        throw error
      }
    } finally {
      try { target.close() } catch { }
    }
  })
}
