// 仅供旧数据回归夹具：模拟早期版本留下的“只在库里”行，不调用已删除的 dualWrite:false。
import path from 'node:path'

export function legacyOnlyRecord(mem, text, id = 'exp_legacy_only_' + Math.random().toString(36).slice(2)) {
  const at = new Date().toISOString()
  return {
    id, at, day: at.slice(0, 10), author: 'self', source: 'own-time', kind: '其它', weight: 'normal',
    then: { text, scene: '', feeling: [], thought: '', unfinished: '', quote: null, state: { at } }, later: [], status: 'kept'
  }
}

export function insertLegacyRecord(mem, row) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(path.join(mem, 'memory.sqlite'))
  try {
    db.prepare('INSERT INTO records (id, day, at, json) VALUES (?, ?, ?, ?)').run(row.id, row.day, row.at, JSON.stringify(row))
  } finally { db.close() }
  return row
}

export function insertLegacyLater(mem, id, thought) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const at = new Date().toISOString()
  const row = { id, at, day: at.slice(0, 10), thought, reason: '', feeling: [] }
  const db = new DatabaseSync(path.join(mem, 'memory.sqlite'))
  try {
    db.prepare("INSERT INTO events (kind, exp_id, at, json) VALUES ('later', ?, ?, ?)").run(id, at, JSON.stringify(row))
  } finally { db.close() }
  return row
}
