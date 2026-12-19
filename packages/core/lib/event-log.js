// 只追加的事件文件：一行一个 JSON。新加的事件类型共用这一份读写，不再各抄一遍
// - readAll：坏行跳过、计数，不阻断读取
// - decide：同一把锁里「重读 → 判断 → 追加」，重复提交只记一次
import fs from 'node:fs'
import path from 'node:path'
import { withFileLock, withWriteLock } from './file-lock.js'

export function createLog(fileName, { valid = (r) => Boolean(r) } = {}) {
  const eventsFile = (memDir) => path.join(memDir, fileName)

  function readAll(memDir) {
    let raw = ''
    try {
      raw = fs.readFileSync(eventsFile(memDir), 'utf8')
    } catch (error) {
      // 只有"还没有这个文件"能当空；权限、是目录、坏盘必须报出来，不能当成 0 条。
      if (error && error.code === 'ENOENT') return { rows: [], bad: 0 }
      const wrapped = new Error('事件日志读不出来：' + path.basename(eventsFile(memDir)) + '：' + String(error && error.message ? error.message : error))
      wrapped.code = 'EVENTS_UNREADABLE'
      wrapped.cause = error
      throw wrapped
    }
    const rows = []
    let bad = 0
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue
      try {
        const r = JSON.parse(line)
        if (r && valid(r)) rows.push(r)
        else bad += 1
      } catch { bad += 1 }
    }
    return { rows, bad }
  }

  // 调用前必须已经持有锁
  function appendUnlocked(memDir, row) {
    const file = eventsFile(memDir)
    let prefix = ''
    try {
      const st = fs.statSync(file)
      if (st.size) {
        const fd = fs.openSync(file, 'r')
        const buf = Buffer.alloc(1)
        fs.readSync(fd, buf, 0, 1, st.size - 1)
        fs.closeSync(fd)
        if (buf[0] !== 10) prefix = '\n'
      }
    } catch { }
    fs.appendFileSync(file, prefix + JSON.stringify(row) + '\n', 'utf8')
    return row
  }

  // judge(rows) 返回要追加的那一行，或 null 表示不用写（noop）
  // 审23-阻断4：业务写先拿目录写锁（外锁 → 建目录 → 内锁），再拿这个文件自己的锁。
  // 以前只拿文件锁：和导入换目录、SQLite 刷新 sources 都不互斥，目录不存在时还会抢先建出来。
  function decide(memDir, judge, opts = {}) {
    return withWriteLock(memDir, () => withFileLock(eventsFile(memDir) + '.lock', () => {
      const row = judge(readAll(memDir).rows)
      if (!row) return { row: null, noop: true }
      return { row: appendUnlocked(memDir, row), noop: false }
    }, opts), { ...opts, create: true })
  }

  return { FILE: fileName, eventsFile, readAll, decide }
}

export const stamp = () => {
  const now = new Date()
  return { at: now.toISOString(), day: now.toLocaleDateString('sv-SE') }
}
