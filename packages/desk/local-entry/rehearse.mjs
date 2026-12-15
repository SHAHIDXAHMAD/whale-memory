import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'

const base = process.argv.at(-1)
assert.match(path.basename(base), /^liubai-check-[a-f0-9]+$/)
app.setPath('userData', path.join(base, 'profile'))
app.on('window-all-closed', () => {})
const passed = []
const mark = name => passed.push(name)
async function run() {
  await app.whenReady()
  assert.equal(app.commandLine.hasSwitch('no-sandbox'), false)
  const skill = path.join(base, 'app/skills/liubai-desk')
  const manifest = JSON.parse(fs.readFileSync(path.join(skill,'skill.json'), 'utf8'))
  const mod = await import(pathToFileURL(path.join(skill, manifest.entry)))
  const entries = new Map()
  let tool
  const ctx = { kind: 'local', chatKey: 'local:owner', chatId: 'owner', proactive: true,
    session: { status: 'running' }, triggerEntries: [], store: { unreadCount: () => 0 },
    onebot: { connected: true } }
  mod.setup({ registerTool(t) { tool = t }, isSkillActive: (id,c) => id === manifest.id && mod.available(c),
    storage: { readable: () => true, get: k => entries.get(k) ?? null,
      set(k,v) { assert.equal(k,'oneWindow'); entries.set(k,v) },
      remove(k) { assert.equal(k,'oneWindow'); entries.delete(k) } } })
  const call = async (action, args = {}, c = ctx) => (await tool.execute(c,{ action, ...args })).content
  const view = async (c = ctx) => (await call('查看', {}, c)).match(/[a-f0-9]{24}$/)?.[0]
  const enter = (code, c = ctx) => call('同意并现在进入', { code }, c)
  const windows = () => BrowserWindow.getAllWindows()
  const empty = () => {
    assert.equal(windows().length, 0)
    assert.equal(ipcMain.listenerCount('liubai-entry:ready'), 0)
  }
  if (manifest.version === '1.1.1') {
    assert.equal(await view(), undefined)
    empty()
    return mark('old entry restored, expired')
  }
  assert.equal(manifest.version,'1.2.0')
  for (const bad of [{kind:'private'}, {kind:'group'}, {chatId:'other'}, {proactive:false},
    {triggerEntries:[{}]}, {store:{unreadCount:()=>1}}, {session:{status:'done'}}]) {
    assert.equal(await view({...ctx,...bad}),undefined)
  }
  empty()
  mark('local proactive scope')
  const c = await view()
  assert.ok(c)
  assert.match(await enter(c,{...ctx,session:{status:'running'}}),/未进入/)
  mod.hooks.onMessage()
  assert.match(await enter(c),/未进入/)
  const revoked = await view()
  await call('撤回')
  assert.match(await enter(revoked),/未进入/)
  empty()
  mark('session, incoming before consent and withdrawal')
  const start = new Date(Date.now()+28800000+180000).toISOString().slice(0,16).replace('T',' ')
  assert.match(await call('选时',{start,minutes:10}),/已登记/)
  assert.equal(await view(),undefined)
  await call('撤回')
  assert.equal(entries.size,0)
  mark('schedule, no early entry, cancellation')
  const accepted = await view()
  assert.match(await enter(accepted),/已进入/)
  const [win] = windows()
  assert.equal(windows().length,1)
  assert.equal(win.isVisible(),false)
  const prefs = win.webContents.getLastWebPreferences()
  assert.equal(prefs.sandbox,true)
  assert.equal(prefs.nodeIntegration,false)
  assert.equal(prefs.contextIsolation,true)
  assert.equal(await win.webContents.executeJavaScript("typeof require === 'undefined' && typeof blankDeskBridge === 'undefined'"),true)
  mark('sandboxed preload and private home')
  mod.hooks.onMessage()
  assert.equal(windows().length,1)
  await call('合上')
  empty()
  assert.match(await enter(accepted),/未进入/)
  mark('no forced interruption, close, no replay')
  const inFlight = enter(await view())
  await call('撤回')
  assert.match(await inFlight,/未进入/)
  empty()
  mark('withdraw while loading')
  const now = Date.now()
  entries.set('oneWindow', {from: now - 1000, until: now + 2500})
  assert.match(await enter(await view()),/已进入/)
  await pause(2900)
  empty()
  await call('撤回', {}, {...ctx,proactive:false})
  assert.equal(entries.size,0)
  mark('slot deadline and local withdrawal')
  assert.match(await enter(await view()),/已进入/)
  ctx.session.status = 'done'
  await pause(450)
  empty()
  mark('turn end cleanup')
  ctx.session = {status:'running'}
  assert.match(await enter(await view()),/已进入/)
  mod.dispose()
  empty()
  mark('dispose cleanup')
  assert.equal(entries.size,0)
}
run().then(() => {
  fs.writeFileSync(path.join(base,'result.json'),JSON.stringify({electron:process.versions.electron,passed},null,2))
  app.exit(0)
}).catch(error => {
  fs.writeFileSync(path.join(base,'error.txt'), String(error.stack))
  app.exit(1)
})
