import fs from 'node:fs'
import path from 'node:path'
import { checkSealStorage } from '../../packages/core/lib/seal-storage.js'
import * as sealEvents from '../../packages/core/lib/seal-events.js'
import { withWriteLock } from '../../packages/core/lib/file-lock.js'

export function repairSealTail(dir, { write = false } = {}) {
  return withWriteLock(dir, () => {
    const got = checkSealStorage(dir, { useCache: false })
    if (!got.present) throw new Error('目录里没有 memory.sqlite，无需补写')
    // 审23-阻断3：两侧都必须零坏行才谈得上「前缀」。坏行被跳过以后剩下的行可能恰好像前缀，补上去反而把分叉藏起来。
    if (got.bad || got.storeBad) {
      throw Object.assign(new Error('封存日志有坏行（JSONL ' + (got.bad || 0) + ' 行，库 ' + (got.storeBad || 0) + ' 行），不能补写；先人工修好坏行。（SEAL_REPAIR_BAD_LINES）'), { code: 'SEAL_REPAIR_BAD_LINES', bad: got.bad || 0, storeBad: got.storeBad || 0 })
    }
    if (got.relation !== 'jsonl-prefix') {
      throw Object.assign(new Error('只有 JSONL 是库的完整前缀、只缺连续尾巴时才能补写；中间缺行或顺序分叉必须重建或人工裁决。（SEAL_REPAIR_REFUSED）'), { code: 'SEAL_REPAIR_REFUSED', relation: got.relation })
    }
    const tail = got.store.slice(got.jsonl.length)
    if (!write) return { ok: true, write: false, appended: 0, available: tail.length }
    const file = sealEvents.eventsFile(dir)
    const backup = file + '.backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid
    // 文件还不存在也等于空前缀；同样先留下一份空备份，再补库里的连续尾巴。
    if (fs.existsSync(file)) fs.copyFileSync(file, backup)
    else fs.writeFileSync(backup, '', 'utf8')
    let prefix = ''
    if (fs.existsSync(file) && fs.statSync(file).size) {
      const fd = fs.openSync(file, 'r')
      const last = Buffer.alloc(1)
      fs.readSync(fd, last, 0, 1, fs.fstatSync(fd).size - 1)
      fs.closeSync(fd)
      if (last[0] !== 10) prefix = '\n'
    }
    fs.appendFileSync(file, prefix + tail.map((row) => JSON.stringify(row) + '\n').join(''), 'utf8')
    return { ok: true, write: true, appended: tail.length, backup }
  })
}
