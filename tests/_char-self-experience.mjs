import fs from 'node:fs'
import path from 'node:path'
import { safeRemove, tmpDir } from './_safety.mjs'

// 固定时刻和文件顺序可以分别指定，便于区分按时间和按追加顺序读。
export function row(id, text, day = '2024-03-01', then = {}) {
  return {
    id, day, at: day + 'T12:00:00.000Z', kind: '其它', weight: 'normal',
    then: { text, thought: '', feeling: [], ...then }, later: []
  }
}

export function writeLines(dir, file, rows) {
  const lines = rows.map(r => typeof r === 'string' ? r : JSON.stringify(r))
  fs.writeFileSync(path.join(dir, file), lines.join('\n') + '\n', 'utf8')
}

export function memory(t, rows = []) {
  const dir = tmpDir('whale-char-')
  t.after(() => safeRemove(dir))
  if (rows.length) writeLines(dir, 'self-experience.jsonl', rows)
  return dir
}
