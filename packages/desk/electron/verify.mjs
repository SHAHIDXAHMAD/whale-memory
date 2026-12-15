import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const [playwrightEntry, electronExe, hostAppArg] = process.argv.slice(2)
if (!playwrightEntry || !electronExe) {
  throw Error('usage: node verify.mjs "<playwright-core入口>" "<Electron程序>" ["宿主app目录"]')
}
const here = path.dirname(fileURLToPath(import.meta.url))
const hostAppText = hostAppArg ?? process.env.FRONT_DESK_HOST_APP ?? ''
if (!hostAppText) throw Error('An isolated host app is required: pass the third argument or FRONT_DESK_HOST_APP')
const hostApp = path.resolve(hostAppText)
if (!fs.existsSync(hostApp)) throw Error('Isolated host app does not exist: ' + hostApp)
const appRoot = path.resolve(here)
const { _electron: electron } = await import(pathToFileURL(path.resolve(playwrightEntry)).href)
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'front-electron-'))
const results = []
const record = (id, actual) => {
  results.push({ id, result: 'PASS', actual })
  console.log('PASS', id)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(fn, timeoutMs = 15_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const value = await fn()
    if (value) return value
    await sleep(40)
  }
  throw Error('wait timed out')
}
const shanghai = (ms) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 19)
const env = {
  ...process.env,
  FRONT_DESK_ROOT: root,
  FRONT_DESK_HOST_APP: hostApp,
  FRONT_DESK_SYSTEM_NODE: process.execPath,
  FRONT_DESK_TEST_MODE: '1',
}
delete env.ELECTRON_RUN_AS_NODE
delete env.QQ_AGENT_NO_SANDBOX
let electronApp
try {
  electronApp = await electron.launch({
    executablePath: path.resolve(electronExe),
    args: ['--user-data-dir=' + path.join(root, 'gui-profile'), appRoot],
    env,
    timeout: 60_000,
  })
  const page = await electronApp.firstWindow()
  page.setDefaultTimeout(20_000)
  const state = () => electronApp.evaluate(() => globalThis.__deskTest.state())
  const admin = (action, payload = {}) => electronApp.evaluate(
    (_electron, { action, payload }) => globalThis.__deskTest.admin(action, payload), { action, payload })
  const sessions = () => electronApp.evaluate(() => globalThis.__deskTest.sessions())
  const invokeFor = (ownerId, token, name, args) => electronApp.evaluate(
    (_electron, { ownerId, token, name, args }) => globalThis.__deskTest.invokeFor(ownerId, token, name, args),
    { ownerId, token, name, args })

  const versions = await electronApp.evaluate(() => globalThis.__deskTest.versions())
  const surface = await page.evaluate(() => ({
    bridge: Object.keys(globalThis.blankDeskBridge ?? {}),
    session: Object.keys(globalThis.blankDeskBridge.openSession()),
    require: typeof require,
    process: typeof process,
    openFixture: typeof openFixture,
    indexedDb: typeof indexedDB,
  }))
  assert.deepEqual(surface.bridge, ['openSession'])
  assert.deepEqual(surface.session.sort(), ['close', 'invoke'])
  assert.equal(surface.require, 'undefined')
  assert.equal(surface.process, 'undefined')
  assert.equal(surface.openFixture, 'undefined')
  const initial = await state()
  assert.equal(initial.pageCount, 0)
  assert.equal(initial.slots.length, 0)
  const initialSnapshot = await admin('snapshot')
  assert.deepEqual(initialSnapshot.state.items, {})
  assert.match(versions.mainNode, /^v20\./)
  assert.match(versions.hostNode, /^v24\./)
  record('E0-runtime-preload-and-noop', { versions, surface, attachedPages: 0, slots: 0 })

  await page.evaluate(async () => {
    window.__session = globalThis.blankDeskBridge.openSession()
    window.__firstRead = await window.__session.invoke('time_read', {})
  })
  let currentSessions = await sessions()
  assert.equal(currentSessions.length, 1)
  const first = currentSessions[0]
  const secondOwner = await electronApp.evaluate(() => globalThis.__deskTest.openSecondWindow())
  const forged = await invokeFor(secondOwner, first.token, 'time_read', {})
  assert.equal(forged.code, 'page_expired')
  const extra = await invokeFor(first.ownerId, first.token, 'time_set', {
    baseVersion: 0, startMs: Date.now() + 5000, endMs: Date.now() + 6000,
    operationId: 'forged-extra-field', scope: 'synthetic-spoof',
  })
  assert.equal(extra.code, 'invalid')
  const adminAttempt = await invokeFor(first.ownerId, first.token, 'openFixture', {})
  assert.equal(adminAttempt.code, 'invalid')
  const afterGuards = await state()
  assert.equal(afterGuards.slots.length, 0)
  record('E1-webContents-identity-and-whitelist', {
    owner: first.ownerId, secondOwner, forged: forged.code,
    extraField: extra.code, openFixture: adminAttempt.code, slots: 0,
  })

  await page.reload()
  await page.waitForLoadState('load')
  const stale = await invokeFor(first.ownerId, first.token, 'time_read', {})
  assert.equal(stale.code, 'page_expired')
  await waitFor(async () => (await state()).pageCount === 0)
  const afterReload = await state()
  assert.equal(afterReload.slots.length, 0)
  assert.equal(afterReload.pageCount, 0)
  record('E2-navigation-revokes-session', { stale: stale.code, attachedPages: 0, slots: 0 })

  await page.locator('#clock').click()
  await page.locator('#slot[open]').waitFor()
  const start = Date.now() + 3500
  const end = start + 60_000
  const startText = shanghai(start)
  const endText = shanghai(end)
  await page.fill('#date', startText.slice(0, 10))
  await page.fill('#start', startText.slice(11, 19))
  await page.fill('#end', endText.slice(11, 19))
  await page.locator('#plan').click()
  await page.locator('#slot[open]').waitFor({ state: 'hidden' })
  await waitFor(async () => (await state()).plan.state === 'offered')
  await page.locator('#shelf').click()
  await waitFor(async () => (await state()).plan.state === 'active')
  await page.locator('#another').click()
  const title = 'KIMI_ELECTRON_SYNTHETIC_TITLE'
  const text = 'KIMI_ELECTRON_SYNTHETIC_BODY'
  await page.fill('#title', title)
  await page.fill('#text', text)
  await page.locator('#save').click()
  await page.waitForFunction(() => document.querySelector('#version')?.textContent === '第 1 版')
  const active = await state()
  assert.equal(active.activeChildren.length, 1)
  await admin('stopSlot', { slotRef: active.plan.slotId, reason: 'revoked' })
  await waitFor(async () => (await state()).plan.state === 'closed')
  const verify = await admin('verify')
  assert.equal(verify.verdict, 'match')
  const snapshot = await admin('snapshot')
  const items = Object.values(snapshot.state.items)
  assert.equal(items.length, 1)
  assert.equal(items[0].title, title)
  assert.equal(items[0].versions[0].text, text)
  record('E3-real-electron-to-private-vault', {
    activeChildren: 0, items: items.length, verify: verify.verdict,
    hostNode: versions.hostNode, mainNode: versions.mainNode,
  })

  const network = await electronApp.evaluate(() => globalThis.__deskTest.networkAttempts())
  const hostOutput = await electronApp.evaluate(() => globalThis.__deskTest.hostOutput())
  assert.deepEqual(network, [])
  assert.ok(!hostOutput.stdout.includes(title) && !hostOutput.stdout.includes(text))
  assert.ok(!hostOutput.stderr.includes(title) && !hostOutput.stderr.includes(text))
  const finalSessions = await sessions()
  assert.ok(finalSessions.every((record) => record.ownerId !== secondOwner))
  record('E4-network-and-process-privacy', {
    externalRequests: network.length, privateMarkersInHostOutput: 0,
  })

  console.log(JSON.stringify({ conclusion: 'PASS', passed: results.length, failed: 0, results }, null, 2))
} catch (error) {
  console.error(error)
  console.log(JSON.stringify({ conclusion: 'FAIL', passed: results.length, results,
    error: String(error?.stack ?? error) }, null, 2))
  process.exitCode = 1
} finally {
  try { await electronApp?.close() } catch {}
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
}
