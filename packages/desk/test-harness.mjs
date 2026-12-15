// 受信测试进程使用的小工具：拉起真实隔离宿主进程，并按通道发请求。
// 浏览器验收只把 page 通道接到受信预加载桥；verify 直接使用同一通道。
import { fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const CANDIDATE_DIR = fileURLToPath(new URL('.', import.meta.url))
export const HOST_RUNNER = path.join(CANDIDATE_DIR, 'host-runner.mjs')
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function hostAppPath(argv = process.argv) {
  const i = argv.indexOf('--host-app')
  if (i >= 0 && argv[i + 1]) return path.resolve(argv[i + 1])
  if (process.env.FRONT_DESK_HOST_APP) return path.resolve(process.env.FRONT_DESK_HOST_APP)
  throw Error('An isolated host app is required: pass --host-app <absolute path> or FRONT_DESK_HOST_APP')
}

export async function waitFor(fn, { timeoutMs = 15_000, intervalMs = 40, message = 'wait timed out' } = {}) {
  const started = Date.now()
  let last
  while (Date.now() - started < timeoutMs) {
    try { const value = await fn(); if (value) return value } catch (error) { last = error }
    await sleep(intervalMs)
  }
  throw Error(message + (last ? ': ' + last.message : ''))
}

export function makeTempRoot(prefix = 'front-desk-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

export function removeRoot(root) {
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 }) } catch {}
}

export async function startHost({ root, hostApp = hostAppPath() }) {
  const child = fork(HOST_RUNNER, ['--root', root, '--host-app', hostApp], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true,
  })
  let stdout = '', stderr = ''
  child.stdout.on('data', (d) => { stdout += String(d) })
  child.stderr.on('data', (d) => { stderr += String(d) })
  let seq = 0
  const pending = new Map()
  const events = []
  let exited = null
  const exitPromise = new Promise((resolve) => child.on('exit', (code, signal) => {
    exited = { code, signal }; resolve(exited)
    for (const p of pending.values()) p.reject(Error(`host exited before reply: ${JSON.stringify(exited)}\n${stderr}`))
    pending.clear()
  }))
  child.on('message', (m) => {
    if (m && typeof m === 'object' && m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      if (m.ok) p.resolve(m.result)
      else p.reject(Error(m.error ?? 'host rpc failed'))
    } else {
      events.push(m)
    }
  })
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('host ready timeout\n' + stderr)), 40_000)
    const check = () => {
      const hit = events.find((m) => m.type === 'ready')
      const fatal = events.find((m) => m.type === 'fatal')
      if (fatal) { clearTimeout(timer); reject(Error('host fatal: ' + fatal.error)) }
      else if (hit) { clearTimeout(timer); resolve(hit) }
      else if (exited) { clearTimeout(timer); reject(Error('host exited before ready\n' + stderr)) }
      else setTimeout(check, 30)
    }
    check()
  })
  const rpc = (channel, action, payload = {}) => new Promise((resolve, reject) => {
    if (exited) { reject(Error('host exited')); return }
    const id = 't' + (++seq)
    const timer = setTimeout(() => {
      if (pending.delete(id)) reject(Error('host rpc timeout: ' + action))
    }, 30_000)
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v) },
      reject: (e) => { clearTimeout(timer); reject(e) },
    })
    child.send({ id, channel, action, ...payload })
  })
  const controller = {
    child, ready, rpc, events,
    get exited() { return exited },
    get stdout() { return stdout },
    get stderr() { return stderr },
    exitPromise,
    page: (action, payload = {}) => rpc('page', action, payload),
    admin: (action, payload = {}) => rpc('admin', action, payload),
    async stop() {
      if (!exited) {
        try { await rpc('admin', 'exit') } catch {}
        try { await Promise.race([exitPromise, sleep(5000)]) } catch {}
      }
      if (!exited) { try { child.kill() } catch {} }
      try { await Promise.race([exitPromise, sleep(3000)]) } catch {}
    },
    async crash() {
      try {
        child.send({ id: 'crash-' + Date.now(), channel: 'admin', action: 'crash' })
      } catch {}
      await Promise.race([exitPromise, sleep(3000)])
      if (!exited) { try { child.kill('SIGKILL') } catch {} }
      try { await Promise.race([exitPromise, sleep(3000)]) } catch {}
    },
  }
  return controller
}
