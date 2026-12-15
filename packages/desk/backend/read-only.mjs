// 阶段 A 施工：真正只读的加密库读取/核验适配。
// 不调用 switchAccess、不补库、不改授权、不写日志、不做隐式热回滚。
// 复用原密文格式与认证逻辑（seal/unseal 与 HMAC 校验），但只从显式只读连接读取。
import fs from 'node:fs'
import path from 'node:path'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { unseal } from './core/seal.js'

const mac = (k, ...parts) => createHmac('sha256', k).update(JSON.stringify(parts)).digest()
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

export function vaultFiles({ root, control, replica }) {
  return {
    main: path.join(root, 'desk.sqlite'),
    control: path.join(control, 'control.sqlite'),
    rescue: path.join(replica, 'recovery.sqlite'),
  }
}

export function snapshotRelevantFiles(paths) {
  const out = {}
  for (const [name, file] of Object.entries(paths)) {
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      const f = file + suffix
      try {
        const st = fs.lstatSync(f)
        if (!st.isFile() || st.isSymbolicLink()) { out[f] = { ok: false }; continue }
        const b = fs.readFileSync(f)
        out[f] = { ok: true, size: st.size, sha: sha256(b), mtimeMs: st.mtimeMs }
      } catch (e) {
        out[f] = { ok: false, code: e && e.code }
      }
    }
  }
  return out
}

export function snapshotTree(base, { exclude = [] } = {}) {
  const out = {}
  if (!fs.existsSync(base)) return out
  const walk = (p) => {
    for (const n of fs.readdirSync(p).sort()) {
      const q = path.join(p, n)
      const rel = path.relative(base, q)
      if (exclude.some((x) => rel === x || rel.startsWith(x + path.sep))) continue
      const st = fs.lstatSync(q)
      if (st.isDirectory()) { walk(q); continue }
      const b = fs.readFileSync(q)
      out[rel] = { size: st.size, sha: sha256(b), mtimeMs: st.mtimeMs }
    }
  }
  walk(base)
  return out
}

function openReadOnly(file) {
  const st = fs.lstatSync(file)
  if (!st.isFile() || st.isSymbolicLink() || st.size === 0) throw Error('unavailable')
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false })
  try { db.exec('PRAGMA busy_timeout=0; PRAGMA query_only=ON') } catch (e) { db.close(); throw e }
  return db
}

function one(db, sql) {
  const row = db.prepare(sql).get()
  if (!row) throw Error('missing row')
  return row
}

// 只读读取一个已经关闭的库。返回解密后的 value 与 epoch；任何缺失/热日志/配对不符都抛错。
export function readClosedVault({ root, control, replica, key, scope }) {
  if (!Buffer.isBuffer(key) || key.length !== 32 || typeof scope !== 'string' || !scope) {
    throw Error('bad key or scope')
  }
  const files = vaultFiles({ root, control, replica })
  for (const file of Object.values(files)) {
    for (const suffix of ['-journal', '-wal', '-shm']) {
      if (fs.existsSync(file + suffix)) throw Error('hot_journal')
    }
  }
  const dm = openReadOnly(files.main)
  let dc, dr
  try {
    dc = openReadOnly(files.control)
    dr = openReadOnly(files.rescue)
    const d = one(dm, 'SELECT blob,stamp FROM desk WHERE id=1')
    const g = one(dc, 'SELECT epoch,tag FROM guard WHERE id=1')
    const r = one(dr, 'SELECT copy,pair,signature FROM latest WHERE id=1')
    const encryption = mac(key, 'desk-body-v1', scope)
    const signing = mac(key, 'desk-witness-v1', scope)
    const context = 'private-desk/v1/' + scope
    const proof = (blob, stamp) => mac(signing, 'recovery-v1', scope, stamp, blob)
    const tag = (blob, epoch, stamp) => mac(signing, context, epoch, stamp, blob)
    if (r.copy !== d.blob || r.pair !== d.stamp) throw Error('pair_mismatch')
    const sig = Buffer.from(r.signature ?? [])
    if (sig.length !== 32 || !timingSafeEqual(sig, proof(r.copy, r.pair))) throw Error('signature_mismatch')
    const tg = Buffer.from(g.tag ?? [])
    if (tg.length !== 32 || !timingSafeEqual(tg, tag(d.blob, g.epoch, d.stamp))) throw Error('tag_mismatch')
    const value = JSON.parse(unseal(d.blob, encryption, context))
    if (value?.format !== 'private-desk/v1' || !value.state || !value.pending) throw Error('format_mismatch')
    return { value, epoch: g.epoch, stamp: d.stamp }
  } finally {
    try { dc?.close() } catch {}
    try { dr?.close() } catch {}
    try { dm.close() } catch {}
  }
}
