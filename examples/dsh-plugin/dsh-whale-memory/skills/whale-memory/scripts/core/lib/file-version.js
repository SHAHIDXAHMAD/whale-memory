// 文件身份与内容的轻量版本键。只用 stat，不读正文；调用方需要一致读时再复核。
import fs from 'node:fs'
import path from 'node:path'

export const MISSING = 'missing'

/** dev:ino:size:mtimeNs:ctimeNs；文件不存在时是 missing。 */
export function fileVersion(file) {
  try {
    const st = fs.statSync(file, { bigint: true })
    if (!st.isFile()) {
      const error = new Error('不是普通文件：' + file)
      error.code = 'EISDIR'
      throw error
    }
    return [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':')
  } catch (error) {
    if (error && error.code === 'ENOENT') return MISSING
    throw error
  }
}

export function sourceVersions(dir, names) {
  const out = {}
  for (const name of names) out[name] = fileVersion(path.join(dir, name))
  return out
}

// 同长度原地改写、改回 mtime、改名替换都逃不过完整版本键。
export const sameVersion = (a, b) => a === b

function parts(key) {
  if (typeof key !== 'string' || key === MISSING) return null
  const fields = key.split(':')
  if (fields.length !== 5) return null
  try { return { dev: BigInt(fields[0]), ino: BigInt(fields[1]), size: BigInt(fields[2]) } } catch { return null }
}

/** 只允许同一个文件保留身份并变长；缺失变存在、换 ino、变短都算变化。 */
export function isAppendOnly(before, after) {
  if (before === after) return true
  const a = parts(before)
  const b = parts(after)
  // 键不同就必须真的变长。同长度原地改写即使改回 mtime，也不能当成追加。
  return Boolean(a && b && a.dev === b.dev && a.ino === b.ino && b.size > a.size)
}
