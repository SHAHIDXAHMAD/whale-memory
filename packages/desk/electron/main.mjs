import { app, BrowserWindow, ipcMain, session } from 'electron'
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const candidate = path.resolve(here, '..')
const html = path.join(candidate, '留白书桌.html')
const htmlUrl = pathToFileURL(html).href
const rootText = process.env.FRONT_DESK_ROOT ?? ''
const root = path.resolve(rootText)
if (!rootText || !path.isAbsolute(rootText) || !path.basename(root).startsWith('front-electron-')) {
  throw Error('FRONT_DESK_ROOT must name an isolated front-electron- directory')
}
const hostApp = path.resolve(process.env.FRONT_DESK_HOST_APP ?? '')
if (!process.env.FRONT_DESK_HOST_APP || !path.isAbsolute(hostApp) || !fs.existsSync(hostApp)) {
  throw Error('FRONT_DESK_HOST_APP must point to the isolated host app copy')
}
const systemNode = process.env.FRONT_DESK_SYSTEM_NODE
if (!systemNode) throw Error('FRONT_DESK_SYSTEM_NODE is required')
const testMode = process.env.FRONT_DESK_TEST_MODE === '1'
const networkAttempts = []
function noteError(error) {
  try {
    fs.mkdirSync(root, { recursive: true })
    fs.appendFileSync(path.join(root, 'main-error.log'), String(error?.stack ?? error) + '\n')
  } catch {}
}
process.on('uncaughtException', (error) => {
  noteError(error)
  console.error(error)
})
let mainWindow = null
let secondWindow = null
let host = null
let closing = false

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('no-first-run')

function createHostController() {
  fs.mkdirSync(root, { recursive: true })
  const child = fork(path.join(candidate, 'host-runner.mjs'), ['--root', root, '--host-app', hostApp], {
    execPath: systemNode,
    execArgv: [],
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      TEMP: os.tmpdir(),
      TMP: os.tmpdir(),
    },
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (data) => { stdout += String(data) })
  child.stderr.on('data', (data) => { stderr += String(data) })
  const pending = new Map()
  const events = []
  let seq = 0
  let exited = null
  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      exited = { code, signal }
      for (const item of pending.values()) item.reject(Error('host exited'))
      pending.clear()
      resolve(exited)
    })
  })
  child.on('message', (message) => {
    if (message?.id && pending.has(message.id)) {
      const item = pending.get(message.id)
      pending.delete(message.id)
      clearTimeout(item.timer)
      if (message.ok) item.resolve(message.result)
      else item.reject(Error(message.error ?? 'host rpc failed'))
    } else if (message) events.push(message)
  })
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('host ready timeout: ' + stderr)), 40_000)
    const check = () => {
      const readyEvent = events.find((event) => event.type === 'ready')
      const fatal = events.find((event) => event.type === 'fatal')
      if (readyEvent) {
        clearTimeout(timer)
        resolve(readyEvent)
      } else if (fatal || exited) {
        clearTimeout(timer)
        reject(Error(fatal?.error ?? 'host exited before ready: ' + stderr))
      } else setTimeout(check, 25)
    }
    check()
  })
  const rpc = (channel, action, payload = {}) => new Promise((resolve, reject) => {
    if (exited) { reject(Error('host exited')); return }
    const id = 'electron.' + (++seq)
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(Error('host rpc timeout: ' + action))
    }, 30_000)
    pending.set(id, { resolve, reject, timer })
    child.send({ id, channel, action, ...payload })
  })
  return {
    child, ready, rpc, events, exitPromise,
    get stdout() { return stdout },
    get stderr() { return stderr },
    get exited() { return exited },
    async stop() {
      if (!exited) {
        try { await rpc('admin', 'exit') } catch {}
        try { await Promise.race([exitPromise, new Promise((resolve) => setTimeout(resolve, 5000))]) } catch {}
      }
      if (!exited) try { child.kill() } catch {}
    },
  }
}

const sessions = new Map()
async function invokeFor(ownerId, token, name, args) {
  const record = sessions.get(token)
  if (!record || record.ownerId !== ownerId) return { ok: false, code: 'page_expired' }
  if (typeof name !== 'string') return { ok: false, code: 'invalid' }
  return host.rpc('page', 'invoke', { handle: record.handle, name, args })
}
async function revokeOwner(ownerId) {
  const owned = []
  for (const [token, record] of sessions) {
    if (record.ownerId === ownerId) {
      sessions.delete(token)
      owned.push(record.handle)
    }
  }
  await Promise.all(owned.map((handle) => host.rpc('page', 'close', { handle }).catch(() => null)))
}
function installSessionIpc() {
  ipcMain.handle('front-desk:open', async (event) => {
    const handle = await host.rpc('page', 'attach')
    if (!handle?.ok || typeof handle.handle !== 'string') return null
    const token = randomUUID()
    sessions.set(token, { ownerId: event.sender.id, handle: handle.handle })
    return token
  })
  ipcMain.handle('front-desk:invoke', (event, input = {}) =>
    invokeFor(event.sender.id, input.token, input.name, input.args))
  ipcMain.handle('front-desk:close', async (event, input = {}) => {
    const record = sessions.get(input.token)
    if (!record || record.ownerId !== event.sender.id) return { ok: false, code: 'page_expired' }
    sessions.delete(input.token)
    return host.rpc('page', 'close', { handle: record.handle })
  })
}
function watchWindow(win) {
  const ownerId = win.webContents.id
  win.webContents.on('did-start-navigation', (event) => {
    if (event.isMainFrame) void revokeOwner(ownerId)
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== htmlUrl) {
      event.preventDefault()
      void revokeOwner(ownerId)
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('render-process-gone', () => { void revokeOwner(ownerId) })
  win.webContents.on('destroyed', () => { void revokeOwner(ownerId) })
}
function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  watchWindow(win)
  win.once('ready-to-show', () => win.show())
  void win.loadFile(html)
  return win
}
function installTestSurface() {
  if (!testMode) return
  globalThis.__deskTest = {
    state: () => host.rpc('admin', 'state'),
    admin: (action, payload = {}) => host.rpc('admin', action, payload),
    sessions: () => [...sessions.entries()].map(([token, record]) => ({ token, ...record })),
    invokeFor,
    async openSecondWindow() {
      if (!secondWindow || secondWindow.isDestroyed()) secondWindow = createWindow()
      await new Promise((resolve) => secondWindow.webContents.once('did-finish-load', resolve))
      return secondWindow.webContents.id
    },
    networkAttempts: () => [...networkAttempts],
    hostOutput: () => ({ stdout: host.stdout, stderr: host.stderr }),
    versions: () => ({
      electron: process.versions.electron,
      mainNode: process.version,
      hostNode: host.events.find((event) => event.type === 'ready')?.node,
      systemNode,
    }),
  }
}

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    if (details.url === htmlUrl || details.url.startsWith('devtools:')) {
      callback({ continue: true })
    } else {
      networkAttempts.push(details.url)
      callback({ cancel: true })
    }
  })
  host = createHostController()
  await host.ready
  await host.rpc('admin', 'open', { options: { budget: { maxWallMs: 120_000 } } })
  installSessionIpc()
  installTestSurface()
  mainWindow = createWindow()
}).catch((error) => {
  noteError(error)
  console.error(error)
  app.exit(1)
})

app.on('window-all-closed', () => app.quit())
app.on('before-quit', (event) => {
  if (closing) return
  closing = true
  event.preventDefault()
  void (async () => {
    if (host) await host.stop()
    app.exit(0)
  })()
})
