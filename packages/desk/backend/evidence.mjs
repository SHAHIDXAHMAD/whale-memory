// 阶段 A 施工：隔离证据区。只写关联、承诺与固定结果码，不写正文、标题或密钥。
import fs from 'node:fs'
import path from 'node:path'

export function createEvidence(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const fd = fs.openSync(file, 'a', 0o600)
  let closed = false
  return {
    file,
    record(entry, { sync = false } = {}) {
      if (closed) throw Error('evidence closed')
      const line = JSON.stringify(entry) + '\n'
      fs.writeSync(fd, line, null, 'utf8')
      if (sync) fs.fsyncSync(fd)
    },
    sync() { if (!closed) fs.fsyncSync(fd) },
    close() { if (!closed) { closed = true; fs.fsyncSync(fd); fs.closeSync(fd) } },
  }
}
