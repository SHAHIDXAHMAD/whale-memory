import { app, BrowserWindow, ipcMain } from 'electron'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

const home = new URL('./留白书桌.html', import.meta.url)
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url))

// Only a local scene. No renderer API for opening a visit or accessing storage.
export function openDesk(onClose) {
  if (!app.isReady() || app.commandLine.hasSwitch('no-sandbox') ||
      app.commandLine.hasSwitch('disable-renderer-sandbox')) throw Error('unavailable')
  const win = new BrowserWindow({
    show: false, skipTaskbar: true, width: 1280, height: 800,
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      devTools: false, partition: 'liubai-' + randomUUID(), preload
    }
  })
  const contents = win.webContents
  let resolveReady
  const ready = new Promise(resolve => { resolveReady = resolve })
  let closed = false
  const timeout = setTimeout(close, 8000)
  function close() {
    if (closed) return
    closed = true
    clearTimeout(timeout)
    ipcMain.removeListener('liubai-entry:ready', attest)
    resolveReady(false)
    if (!win.isDestroyed()) win.destroy()
    onClose()
  }
  function attest(event, state) {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame) return
    if (event.senderFrame.url !== home.href || state?.sandboxed !== true ||
        state.isolated !== true || state.home !== true) return close()
    clearTimeout(timeout)
    ipcMain.removeListener('liubai-entry:ready', attest)
    resolveReady(true)
  }
  try {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', event => event.preventDefault())
    contents.once('render-process-gone', close)
    win.once('closed', close)
    ipcMain.on('liubai-entry:ready', attest)
    contents.once('did-finish-load', () => contents.once('did-start-navigation', close))
    win.loadFile(fileURLToPath(home)).catch(close)
    return { ready, close }
  } catch (error) {
    close()
    throw error
  }
}
