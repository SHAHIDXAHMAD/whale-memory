// 留白书桌 · 前端正式接线隔离候选：真实浏览器自测。
// 用法：node browser-verify.mjs "<Playwright 入口绝对路径>" "<Edge 程序绝对路径>"
// 每个场景使用全新临时宿主目录、全新浏览器上下文和虚构材料；除页面文件外禁止外网请求。
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import {
  startHost, makeTempRoot, removeRoot, waitFor, hostAppPath, sleep, CANDIDATE_DIR,
} from './test-harness.mjs'

const [playwrightEntry, edgeExe] = process.argv.slice(2)
if (!playwrightEntry || !edgeExe) {
  console.error('请指定 Playwright 入口和浏览器绝对路径')
  process.exit(2)
}
const { chromium } = await import(pathToFileURL(playwrightEntry))
const entryUrl = pathToFileURL(path.join(CANDIDATE_DIR, '留白书桌.html')).href

const results = []
const failures = []
const must = (cond, message) => { if (!cond) throw Error(message) }
const J = (v) => JSON.stringify(v)
const now = () => Date.now()
const startedAt = new Date().toISOString()
const FORBIDDEN_RESPONSE_TERMS = ['grant-', '"slotId"', '"proof"', '"sig"', '"run_id"', '"key"', '"vault"']

function readFixtureKey(base) {
  try {
    return JSON.parse(fs.readFileSync(path.join(base, 'fixture-environment.json'), 'utf8')).key ?? null
  } catch { return null }
}

async function runScenario({ id, name, operation, expected }, fn) {
  try {
    const actual = await fn()
    results.push({ id, name, operation, expected, actual, result: 'PASS' })
    console.log('PASS', id, name)
  } catch (error) {
    const message = String(error?.message ?? error)
    results.push({ id, name, operation, expected, actual: { error: message }, result: 'FAIL' })
    failures.push(id)
    console.error('FAIL', id, name, message)
  }
}

function shanghai(ms) {
  return new Date(ms + 8 * 3600000).toISOString()
}

async function waitHost(host, predicate, message = 'host wait timeout', timeoutMs = 12000) {
  return waitFor(async () => {
    const st = await host.admin('state')
    return predicate(st) ? st : null
  }, { timeoutMs, message })
}

async function fit(h) {
  const ok = await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll('dialog[open]')].every((el) => el.scrollWidth <= el.clientWidth + 1))
  must(ok, 'layout overflow at ' + h.page.url())
}

async function assertClean(h) {
  await fit(h)
  must(h.errors.length === 0, 'page/console errors: ' + h.errors.join(' | '))
  must(h.requests.length === 0, 'external requests: ' + h.requests.join(' | '))
  must(h.responseViolations.length === 0, 'page response violations: ' + h.responseViolations.join(' | '))
}

async function waitVersion(h, value) {
  await h.page.waitForFunction((expected) => document.querySelector('#version')?.textContent === expected,
    value, { timeout: 15000 })
}

async function waitText(h, selector, value) {
  await h.page.waitForFunction(([s, v]) => document.querySelector(s)?.textContent === v,
    [selector, value], { timeout: 15000 })
}

function processAlive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

async function waitPidGone(pid, timeoutMs = 6000) {
  const started = now()
  while (now() - started < timeoutMs) {
    if (!processAlive(pid)) return true
    await sleep(50)
  }
  return false
}

async function click(h, selector) {
  await h.page.locator(selector).click()
}

async function newDeskPage(context, host, { markers = {}, viewportName = '' } = {}) {
  const page = await context.newPage()
  const errors = []
  const requests = []
  const consoleMessages = []
  const dialogs = []
  const handles = new Set()
  const responseViolations = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text())
    else consoleMessages.push(m.text())
  })
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept() })
  await page.exposeBinding('__deskPageRpc', async (_source, msg) => {
    try {
      if (!msg || typeof msg !== 'object' || typeof msg.op !== 'string') return { ok: false, code: 'invalid' }
      let result
      if (msg.op === 'attach') {
        result = await host.page('attach')
        if (result?.ok === true && typeof result.handle === 'string') handles.add(result.handle)
      } else if (msg.op === 'invoke') {
        result = await host.page('invoke', { handle: msg.handle, name: msg.name, args: msg.args })
      } else if (msg.op === 'close' || msg.op === 'detach') {
        if (handles.has(msg.handle)) handles.delete(msg.handle)
        result = await host.page(msg.op, { handle: msg.handle })
      } else {
        return { ok: false, code: 'invalid' }
      }
      let text = ''
      try { text = J(result) } catch {}
      for (const term of FORBIDDEN_RESPONSE_TERMS) {
        if (text.includes(term)) responseViolations.push('response term ' + term)
      }
      for (const [label, value] of Object.entries(markers)) {
        if (value && text.includes(value)) responseViolations.push('response marker ' + label)
      }
      return result
    } catch (error) {
      return { ok: false, code: 'unavailable' }
    }
  })
  await page.addInitScript(() => {
    window.blankDeskBridge = {
      openSession() {
        let handle = null
        return {
          async invoke(name, args = {}) {
            if (!handle) {
              const a = await window.__deskPageRpc({ op: 'attach' })
              if (!a || a.ok !== true || typeof a.handle !== 'string')
                return { ok: false, code: (a && a.code) || 'unavailable' }
              handle = a.handle
            }
            return window.__deskPageRpc({ op: 'invoke', handle, name, args })
          },
          async close() {
            if (handle) {
              const h = handle
              handle = null
              await window.__deskPageRpc({ op: 'close', handle: h })
            }
          },
        }
      },
    }
  })
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame()) return
    for (const handle of [...handles]) {
      handles.delete(handle)
      host.page('detach', { handle }).catch(() => {})
    }
  })
  page.on('close', () => {
    for (const handle of [...handles]) {
      handles.delete(handle)
      host.page('detach', { handle }).catch(() => {})
    }
  })
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url === entryUrl) return route.continue()
    requests.push(url)
    return route.abort()
  })
  await page.goto(entryUrl)
  await page.locator('#home').waitFor()
  return { page, errors, requests, consoleMessages, dialogs, handles, responseViolations, viewportName }
}

async function openSlotViaUI(h, host, { startOffset = 3500, duration = 60000, baseVersion } = {}) {
  const alreadyOpen = await h.page.locator('#slot').evaluate((el) => el.open).catch(() => false)
  if (!alreadyOpen) {
    await h.page.locator('#clock').click()
    await h.page.locator('#slot[open]').waitFor()
  }
  const start = now() + startOffset
  const end = start + duration
  const s = shanghai(start), e = shanghai(end)
  await h.page.fill('#date', s.slice(0, 10))
  await h.page.fill('#start', s.slice(11, 19))
  await h.page.fill('#end', e.slice(11, 19))
  await h.page.locator('#plan').click()
  await h.page.locator('#slot[open]').waitFor({ state: 'hidden', timeout: 15000 })
  const st = await waitHost(host, (x) => x.plan.version >= (baseVersion ?? 0) + 1 && x.plan.state !== 'none',
    'slot was not scheduled/revised')
  return { start, end, state: st }
}

let browser
try {
  browser = await chromium.launch({
    executablePath: edgeExe, headless: true,
    args: ['--disable-background-networking', '--disable-sync', '--no-first-run', '--disable-component-update'],
  })

  async function withBrowserFixture({ hostOptions = {}, viewport, hasTouch }, fn) {
    const root = makeTempRoot('fd-browser-')
    let host = null, context = null
    try {
      host = await startHost({ root, hostApp: hostAppPath() })
      const opened = await host.admin('open', { options: hostOptions })
      context = await browser.newContext({
        viewport, hasTouch: !!hasTouch, serviceWorkers: 'block', timezoneId: 'Asia/Shanghai',
      })
      context.setDefaultTimeout(15000)
      return await fn({ root, host, opened, context })
    } finally {
      try { await context?.close() } catch {}
      try { await host?.stop() } catch {}
      removeRoot(root)
    }
  }

  // B0：原验收条件的页面基线，桌面与两个窄屏各用全新宿主和浏览器上下文。
  await runScenario({
    id: 'B1',
    name: '页面只暴露会话白名单，不能调用 openFixture 或测试管理面',
    operation: '在真实浏览器里检查 window、blankDeskBridge 和 session 形状；经页面桥尝试 attach、invoke(openFixture)、admin 通道和带 scope 额外字段的 time_set，再 detach。',
    expected: '页面无 openFixture 全局；会话只有 invoke/close；页面桥对测试管理动作与额外字段一律 invalid；宿主不因此创建预约、作品或遗留页面句柄。',
  }, async () => {
    return withBrowserFixture({
      viewport: { width: 1280, height: 800 }, hostOptions: {},
    }, async ({ host, opened, context }) => {
      const key = readFixtureKey(opened.base)
      const h = await newDeskPage(context, host, { markers: { 'vault-key': key } })
      const surface = await h.page.evaluate(async () => {
        const bridge = window.blankDeskBridge
        const session = bridge.openSession()
        const attach = await window.__deskPageRpc({ op: 'attach' })
        const handle = attach?.handle
        const openFixture = await window.__deskPageRpc({
          op: 'invoke', handle, name: 'openFixture', args: {},
        })
        const admin = await window.__deskPageRpc({ op: 'admin', action: 'state' })
        const extra = await window.__deskPageRpc({
          op: 'invoke', handle, name: 'time_set',
          args: { baseVersion: 0, startMs: Date.now() + 5000, endMs: Date.now() + 6000,
            operationId: crypto.randomUUID(), scope: 'synthetic-spoof' },
        })
        await window.__deskPageRpc({ op: 'detach', handle })
        return {
          openFixtureGlobal: typeof window.openFixture,
          bridgeKeys: Object.keys(bridge).sort(),
          sessionKeys: Object.keys(session).sort(),
          attachOk: attach?.ok === true,
          handleType: typeof handle,
          openFixture, admin, extra,
        }
      })
      must(surface.openFixtureGlobal === 'undefined', 'page must not expose openFixture global')
      must(J(surface.bridgeKeys) === J(['openSession']), 'page bridge must only expose openSession')
      must(surface.sessionKeys.length === 2 && surface.sessionKeys.includes('invoke') &&
        surface.sessionKeys.includes('close'), 'session must only expose invoke/close')
      must(surface.attachOk === true && surface.handleType === 'string', 'page session should attach')
      must(surface.openFixture.ok === false && surface.openFixture.code === 'invalid',
        'openFixture through page bridge must be invalid')
      must(surface.admin.ok === false && surface.admin.code === 'invalid',
        'admin/testing channel through page bridge must be invalid')
      must(surface.extra.ok === false && surface.extra.code === 'invalid',
        'extra scope field through page bridge must be invalid')
      await sleep(100)
      const st = await host.admin('state')
      must(st.plan.state === 'none' && st.slots.length === 0 && st.pageCount === 0 &&
        st.activeChildren.length === 0, 'forbidden page attempts must not create or retain state')
      await assertClean(h)
      return {
        openFixtureGlobal: 'undefined', bridge: ['openSession'], session: ['close', 'invoke'],
        forbiddenMethods: 'invalid', adminChannel: 'invalid', extraFields: 'invalid',
        hostState: '0 slots, 0 pages, 0 works',
      }
    })
  })

  // B0：原验收条件的页面基线，桌面与两个窄屏各用全新宿主和浏览器上下文。
  for (const [suffix, width, height] of [['desktop', 1280, 800], ['narrow', 390, 844], ['small', 320, 680]]) {
    await runScenario({
      id: 'B0-' + suffix,
      name: `页面基线 · ${width}×${height}`,
      operation: '新宿主、新上下文打开页面；无操作不建库/不列目录/不预约；预约近未来空档；创建同名/空标题/首尾空白作品；保存、历史只读、搁置/定稿/恢复、未保存离开保护、两页版本冲突、合上/刷新、明确撤回。',
      expected: '无操作零宿主与浏览器业务数据；文字按文本渲染、无脚本或 img 元素；保存/冲突/状态行为符合正式接线；无控制台错误、外网请求或横向溢出；撤回活动空档显示受理后写者退出。',
    }, async () => {
      return withBrowserFixture({
        viewport: { width, height }, hasTouch: width < 650,
        hostOptions: { budget: { maxWallMs: 300000 } },
      }, async ({ host, opened, context }) => {
        const key = readFixtureKey(opened.base)
        const h = await newDeskPage(context, host, { markers: { 'vault-key': key }, viewportName: suffix })
        const actual = {}
        await assertClean(h)
        const initial = await host.admin('state')
        must(initial.plan.state === 'none' && initial.slots.length === 0 && initial.pageCount === 0 &&
          initial.activeChildren.length === 0, 'fresh host should have no plan/slot/page/writer')
        const idb0 = await h.page.evaluate(async () => (await indexedDB.databases()).length)
        must(idb0 === 0, 'page must not create a browser business database')

        // 合上、再开、刷新都不应自动连宿主或产生数据。
        await click(h, '#close'); await h.page.locator('#rest').waitFor()
        await click(h, '#open'); await h.page.locator('#home').waitFor()
        await sleep(80)
        let st = await host.admin('state')
        must(st.pageCount === 0 && st.slots.length === 0 && st.plan.state === 'none',
          'close/open must not attach or create data')
        await h.page.reload(); await h.page.locator('#home').waitFor(); await sleep(120)
        st = await host.admin('state')
        must(st.pageCount === 0 && st.slots.length === 0 && st.plan.state === 'none',
          'reload must not attach or create data')
        actual.noOp = { idb: idb0, hostSlots: 0, hostItems: 0, attachedPages: 0 }

        // 空档：先触发结束早于开始的拒绝，再预约真实墙钟。
        await h.page.locator('#clock').click()
        await h.page.locator('#slot[open]').waitFor()
        const tomorrow = shanghai(now() + 86400000)
        await h.page.fill('#date', tomorrow.slice(0, 10))
        await h.page.fill('#start', '15:00')
        await h.page.fill('#end', '14:00')
        await h.page.locator('#plan').click()
        await h.page.locator('#slot .message').waitFor()
        must((await h.page.locator('#slot .message').innerText()).includes('请选择未来的时间'),
          'earlier end must be rejected by page validation')
        await assertClean(h)

        const slot = await openSlotViaUI(h, host, { startOffset: 4000, duration: 90000 })
        must(slot.state.plan.state === 'scheduled' && slot.state.plan.version === 1,
          'page time_set should schedule: ' + J(slot.state.plan))
        await h.page.locator('#clock').click()
        await h.page.locator('#slot[open]').waitFor()
        const scheduledText = await h.page.locator('#current').innerText()
        must(scheduledText.includes('已安排'), 'page should show scheduled state: ' + scheduledText)
        await h.page.locator('#slot .cross').click()
        await h.page.locator('#slot').waitFor({ state: 'hidden' })

        await waitHost(host, (x) => x.plan.state === 'offered', 'slot did not open at real wall clock')
        await h.page.locator('#clock').click()
        await h.page.locator('#slot[open]').waitFor()
        must((await h.page.locator('#current').innerText()).includes('已到点'),
          'page should expose offered state')
        const offeredState = await host.admin('state')
        must(offeredState.activeChildren.length === 0,
          'opening the slot dialog must not enter or start a writer')
        await h.page.locator('#slot .cross').click()
        await h.page.locator('#slot').waitFor({ state: 'hidden' })
        await h.page.locator('#shelf').click()
        await h.page.locator('#empty').waitFor({ state: 'visible' })
        await waitHost(host, (x) => x.plan.state === 'active' && x.activeChildren.length === 1,
          'first page action did not enter and start one writer')
        actual.slot = { start: slot.start, end: slot.end }

        const title1 = '<em>同名试作</em><img src=x onerror=alert(1)>'
        const body1 = '合成！ <script>throw Error(1)</script><img src=x onerror=alert(1)>'
        const body2 = '第二稿，删去一行。'
        const body3 = '正式第三稿'
        await h.page.locator('#another').click()
        await h.page.locator('#editor').waitFor()
        await h.page.fill('#title', title1)
        await h.page.fill('#text', body1)
        await h.page.locator('#brand').click()
        await h.page.locator('#warning[open]').waitFor()
        await h.page.locator('#stay').click()
        await h.page.locator('#warning').waitFor({ state: 'hidden' })
        must(await h.page.inputValue('#text') === body1, 'unsaved navigation protection must keep draft')
        await h.page.locator('#save').click()
        await waitVersion(h, '第 1 版')
        must((await h.page.locator('#toast').innerText()).includes('已保存'),
          'success prompt should say host save')
        const afterFirstSave = await waitHost(host, (x) => x.writer && x.writer.operationCount >= 1,
          'first create not recorded')

        await h.page.fill('#text', body2)
        await h.page.locator('#save').click()
        await waitVersion(h, '第 2 版')

        await h.page.locator('#history').click()
        await h.page.locator('#versions[open]').waitFor()
        await h.page.locator('#prev').click()
        await h.page.waitForFunction((t) => document.querySelector('#preview')?.textContent === t, body1)
        must(await h.page.locator('#preview script').count() === 0, 'history preview must not create script')
        must(await h.page.locator('#preview img').count() === 0, 'history preview must not create img')
        await h.page.locator('#next').click()
        await h.page.waitForFunction((t) => document.querySelector('#preview')?.textContent === t, body2)
        await h.page.locator('#versions .cross').click()
        await h.page.locator('#versions').waitFor({ state: 'hidden' })

        // 历史预览后改状态：页面先回读当前稿，受信网关才允许改状态。
        await h.page.locator('#pause').click()
        await waitText(h, '#state', '已搁置')
        must(await h.page.locator('#text').evaluate((el) => el.readOnly), 'paused work must be read-only')
        await h.page.locator('#resume').click()
        await waitText(h, '#state', '可编辑')
        await h.page.locator('#finish').click()
        await waitText(h, '#state', '已定稿')
        await h.page.locator('#resume').click()
        await waitText(h, '#state', '可编辑')

        await h.page.locator('#close').click()
        await h.page.locator('#rest').waitFor()
        must(await h.page.inputValue('#text') === '', 'rest view should clear editor')
        st = await host.admin('state')
        must(st.plan.state === 'active' && st.activeChildren.length === 1,
          'closing the book desk must not end the current opportunity or lose writer tracking')
        await h.page.reload()
        await h.page.locator('#home').waitFor()
        await waitHost(host, (x) => x.pageCount === 0, 'old tracked page handle did not drop after close/reload')
        st = await host.admin('state')
        must(st.plan.state === 'active' && st.activeChildren.length === 1,
          'reload must not end current opportunity or create hidden state')
        const slotsBeforeReload = st.slots.length
        const versionBeforeReload = st.plan.version

        await h.page.locator('#clock').click()
        await h.page.locator('#slot[open]').waitFor()
        const activeText = await h.page.locator('#current').innerText()
        must(activeText.includes('开放中'), 'after reload the page should show active opportunity: ' + activeText)
        await h.page.locator('#slot .cross').click()
        await h.page.locator('#slot').waitFor({ state: 'hidden' })

        await h.page.locator('#shelf').click()
        await h.page.locator('.entry').first().waitFor()
        must(await h.page.locator('.entry em').count() === 0, 'work title markup must be text')
        must(await h.page.locator('.entry img').count() === 0, 'work title img must be text')
        const entryTitles = await h.page.locator('.entry strong').allTextContents()
        must(entryTitles.includes(title1), 'same raw title should be shown as text')
        await h.page.locator('.entry').first().click()
        await h.page.locator('#editor').waitFor()
        must(await h.page.inputValue('#text') === body2, 'work should survive close/reload')
        must(await h.page.inputValue('#title') === title1, 'title should survive unchanged')

        // 第二个页面并发修改同一作品。
        const h2 = await newDeskPage(context, host, { markers: { 'vault-key': key }, viewportName: suffix + '-peer' })
        await h2.page.locator('#shelf').click()
        await h2.page.locator('.entry').first().waitFor()
        await h2.page.locator('.entry').first().click()
        await h2.page.locator('#editor').waitFor()
        must(await h2.page.inputValue('#text') === body2, 'second page should read current draft')
        await h.page.fill('#text', body3)
        await h.page.locator('#save').click()
        await waitVersion(h, '第 3 版')
        await h2.page.fill('#text', '草稿留在这里')
        await h2.page.locator('#save').click()
        await h2.page.locator('#conflict').waitFor({ state: 'visible' })
        must(await h2.page.inputValue('#text') === '草稿留在这里', 'conflicting page must keep its draft')
        await h2.page.locator('#reload').click()
        await h2.page.locator('#warning[open]').waitFor()
        await h2.page.locator('#discard').click()
        await h2.page.locator('#conflict').waitFor({ state: 'hidden' })
        must(await h2.page.inputValue('#text') === body3, 'reloaded page should show newer committed text')
        await assertClean(h2)

        await h.page.locator('#libraryFromEditor').click()
        await h.page.locator('#library').waitFor()
        await h.page.locator('#another').click()
        await h.page.fill('#title', title1)
        await h.page.locator('#save').click()
        await waitVersion(h, '第 1 版')
        await h.page.locator('#libraryFromEditor').click()
        await h.page.waitForFunction((t) =>
          [...document.querySelectorAll('.entry strong')].filter((n) => n.textContent === t).length === 2, title1)
        const sameTitles = await h.page.locator('.entry strong').allTextContents()
        must(sameTitles.filter((t) => t === title1).length === 2, 'two same-name works should both appear')

        await h.page.locator('#another').click()
        await h.page.locator('#save').click()
        await waitVersion(h, '第 1 版')
        await h.page.locator('#libraryFromEditor').click()
        await h.page.locator('.entry').filter({ hasText: '未命名' }).first().click()
        await h.page.locator('#editor').waitFor()
        must(await h.page.inputValue('#title') === '', 'empty title must not be replaced by placeholder')
        must(await h.page.inputValue('#text') === '', 'empty body must stay empty')
        await h.page.locator('#libraryFromEditor').click()
        await h.page.locator('#another').click()
        await h.page.fill('#title', '  海边  ')
        await h.page.locator('#save').click()
        await waitVersion(h, '第 1 版')
        await h.page.locator('#libraryFromEditor').click()
        await h.page.locator('.entry').filter({ hasText: '海边' }).first().click()
        await h.page.locator('#editor').waitFor()
        must(await h.page.inputValue('#title') === '  海边  ', 'leading/trailing spaces must be preserved')

        // 明确撤回活动空档：先显示受理，再等写者退出后显示结束。
        await h.page.locator('#clock').click()
        await h.page.locator('#slot[open]').waitFor()
        must((await h.page.locator('#current').innerText()).includes('开放中'),
          'active slot should show active before explicit cancel')
        await h.page.locator('#cancelSlot').click()
        await h.page.locator('#slot .message').waitFor()
        must((await h.page.locator('#slot .message').innerText()).includes('撤回已受理'),
          'active cancel should first show accepted, not already closed')
        const closingText = await h.page.locator('#current').innerText()
        must(/正在收尾|已结束/.test(closingText), 'active cancel should distinguish closing/closed: ' + closingText)
        await h.page.waitForFunction(() => document.querySelector('#current')?.textContent.includes('已结束'),
          null, { timeout: 10000 })
        await h.page.locator('#slot .cross').click()
        await h.page.locator('#slot').waitFor({ state: 'hidden' })
        const closed = await waitHost(host, (x) => x.plan.state === 'closed' && x.activeChildren.length === 0,
          'explicit cancel did not close writer')
        const verify = await host.admin('verify')
        must(verify.verdict === 'match' && verify.treeStable === true,
          'final read-only verification should match: ' + J(verify))
        const snap = await host.admin('snapshot')
        must(snap.ok === true && Object.keys(snap.state.items).length === 4,
          'expected four works in private vault: ' + J(Object.keys(snap.state.items)))
        const stored = Object.values(snap.state.items).map((it) => ({ title: it.title, text: it.versions.at(-1).text }))
        must(stored.some((it) => it.title === title1 && it.text === body3), 'first work final text missing')
        must(stored.filter((it) => it.title === title1).length === 2, 'two same-title works missing')
        must(stored.some((it) => it.title === '' && it.text === ''), 'empty title/body work missing')
        must(stored.some((it) => it.title === '  海边  ' && it.text === ''), 'space-preserved title missing')
        const finalState = await host.admin('state')
        must(finalState.plan.state === 'closed' && finalState.activeChildren.length === 0,
          'after cancel the slot should be closed with no writer')
        const tr = await h.page.evaluate(async () => (await indexedDB.databases()).length)
        must(tr === 0, 'page must still not create browser business DB')
        await assertClean(h)
        actual.works = 4
        actual.verify = verify.verdict
        actual.sameName = 2
        actual.emptyTitle = true
        actual.spaceTitle = true
        actual.conflictKeptDraft = true
        actual.closeReloadKeptOpportunity = true
        actual.cancelShowsAcceptedThenClosed = true
        actual.consoleErrors = 0
        actual.externalRequests = 0
        actual.overflow = false
        actual.responseViolations = 0
        actual.slotsAfterReload = slotsBeforeReload
        actual.versionAfterReload = versionBeforeReload
        return actual
      })
    })
  }

  // B2：丢失写回执后页面保留草稿，原样重试只提交一次。
  await runScenario({
    id: 'B2',
    name: '页面在保存回执丢失后保留草稿，原样重试不重复创建',
    operation: '真实页面创建并保存作品；admin 预置一次写回执丢弃；页面保存得到未确认；不改内容再点保存；查私有库版本和只读核验。',
    expected: '第一次保存显示未确认、草稿仍在；第二次保存成功且版本只增加一版；最终核验 match。',
  }, async () => {
    return withBrowserFixture({
      viewport: { width: 1280, height: 800 }, hostOptions: { budget: { maxWallMs: 300000 } },
    }, async ({ host, opened, context }) => {
      const key = readFixtureKey(opened.base)
      const h = await newDeskPage(context, host, { markers: { 'vault-key': key } })
      const slot = await openSlotViaUI(h, host, { startOffset: 3500, duration: 60000 })
      await waitHost(host, (x) => x.plan.state === 'offered')
      await h.page.locator('#shelf').click()
      await h.page.locator('#empty').waitFor({ state: 'visible' })
      await waitHost(host, (x) => x.plan.state === 'active' && x.activeChildren.length === 1)
      await h.page.locator('#another').click()
      await h.page.fill('#title', '回执测试')
      await h.page.fill('#text', '第一稿')
      await h.page.locator('#save').click()
      await waitVersion(h, '第 1 版')
      await h.page.fill('#text', '回执丢失后重试')
      const arm = await host.admin('armDropNextWrite')
      must(arm.ok === true && arm.armed === true, 'drop fault not armed')
      await h.page.locator('#save').click()
      await h.page.waitForFunction(() => document.querySelector('#draft')?.textContent === '需要重新载入核对',
        null, { timeout: 10000 })
      must(await h.page.inputValue('#text') === '回执丢失后重试', 'draft must remain after unconfirmed save')
      const toast = await h.page.locator('#toast').innerText()
      must(toast.includes('未确认'), 'page should report unconfirmed, not success: ' + toast)
      await h.page.locator('#save').click()
      await waitVersion(h, '第 2 版')
      await h.page.waitForFunction(() => document.querySelector('#draft')?.textContent === '已保存',
        null, { timeout: 10000 })
      const st = await host.admin('state')
      await host.admin('stopSlot', { slotRef: st.plan.slotId, reason: 'revoked' })
      await waitHost(host, (x) => x.plan.state === 'closed' && x.activeChildren.length === 0)
      const verify = await host.admin('verify')
      must(verify.verdict === 'match' && verify.counts.confirmed === 2,
        'lost-receipt retry should verify as exactly two confirmed writes: ' + J(verify))
      const snap = await host.admin('snapshot')
      const item = Object.values(snap.state.items)[0]
      must(item && item.versions.length === 2 && item.versions.at(-1).text === '回执丢失后重试',
        'private vault should have exactly two versions after retry')
      await assertClean(h)
      return {
        versions: item.versions.length, verify: verify.verdict,
        draftKept: true, retryIdempotent: true, slotStart: slot.start,
      }
    })
  })

  // B3：暂存后回执不明进入未决；页面保留草稿，显示未决且不提供清除入口。
  await runScenario({
    id: 'B3',
    name: '暂存后回执不明：页面保留草稿、显示未决、不能清除未决',
    operation: '先在普通机会建作品；停止后再开新机会并预置 stage_only 故障；页面重新读取后保存得到未确认；重试同号；打开空档对话框检查未决。',
    expected: '页面未确认且草稿在；同号重试不写成功；空档显示未决、新空档按钮禁用、撤回按钮隐藏；未决不因页面操作消失。',
  }, async () => {
    return withBrowserFixture({
      viewport: { width: 1280, height: 800 }, hostOptions: { budget: { maxWallMs: 300000 } },
    }, async ({ host, opened, context }) => {
      const key = readFixtureKey(opened.base)
      const h = await newDeskPage(context, host, { markers: { 'vault-key': key } })
      await openSlotViaUI(h, host, { startOffset: 3500, duration: 60000 })
      await waitHost(host, (x) => x.plan.state === 'offered')
      await h.page.locator('#shelf').click()
      await h.page.locator('#empty').waitFor({ state: 'visible' })
      await waitHost(host, (x) => x.plan.state === 'active' && x.activeChildren.length === 1)
      await h.page.locator('#another').click()
      await h.page.fill('#title', '未决测试')
      await h.page.fill('#text', '已提交的第一稿')
      await h.page.locator('#save').click()
      await waitVersion(h, '第 1 版')
      const st1 = await host.admin('state')
      await host.admin('stopSlot', { slotRef: st1.plan.slotId, reason: 'revoked' })
      await waitHost(host, (x) => x.plan.state === 'closed' && x.activeChildren.length === 0)

      await host.admin('setNextWriterFault', { fault: 'stage_only' })
      await h.page.locator('#clock').click()
      await h.page.locator('#slot[open]').waitFor()
      const start = now() + 3500, end = start + 60000
      await h.page.fill('#date', shanghai(start).slice(0, 10))
      await h.page.fill('#start', shanghai(start).slice(11, 19))
      await h.page.fill('#end', shanghai(end).slice(11, 19))
      await h.page.locator('#plan').click()
      await h.page.locator('#slot[open]').waitFor({ state: 'hidden', timeout: 15000 })
      await waitHost(host, (x) => x.plan.state === 'offered')

      // 新机会里先重新读当前稿，再保存；暂存故障只影响写。
      await h.page.locator('#libraryFromEditor').click()
      await h.page.locator('.entry').first().waitFor()
      await h.page.locator('.entry').first().click()
      await h.page.locator('#editor').waitFor()
      await waitHost(host, (x) => x.plan.state === 'active' && x.activeChildren.length === 1)
      await h.page.fill('#text', '未确认的草稿必须保留')
      await h.page.locator('#save').click()
      await h.page.waitForFunction(() => document.querySelector('#draft')?.textContent === '需要重新载入核对',
        null, { timeout: 12000 })
      must(await h.page.inputValue('#text') === '未确认的草稿必须保留', 'draft must remain on unconfirmed stage')
      const frozen = await waitHost(host, (x) => x.plan.state === 'unresolved' && x.scopeUnresolved,
        'stage_only write should leave unresolved')
      await h.page.locator('#save').click()
      await h.page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('同号操作'),
        null, { timeout: 10000 })
      must(await h.page.inputValue('#text') === '未确认的草稿必须保留', 'draft must remain after unresolved retry')

      await h.page.locator('#clock').click()
      await h.page.locator('#slot[open]').waitFor()
      const unresolvedText = await h.page.locator('#current').innerText()
      must(unresolvedText.includes('未决'), 'page should display unresolved state: ' + unresolvedText)
      must(await h.page.locator('#plan').isDisabled(), 'new slot button must be disabled while unresolved')
      must(await h.page.locator('#cancelSlot').isHidden(), 'cancel slot button must not offer clearing unresolved')
      await h.page.locator('#slot .cross').click()
      await h.page.locator('#slot').waitFor({ state: 'hidden' })
      const after = await host.admin('state')
      must(after.plan.state === 'unresolved' && after.scopeUnresolved,
        'unresolved must survive page operations')
      await assertClean(h)
      return {
        draftKept: true, pageUnresolved: unresolvedText, newSlotDisabled: true,
        cancelHidden: true, state: after.plan.state,
      }
    })
  })

  // B4：合上不撤回未来空档；明确撤回才取消。
  await runScenario({
    id: 'B4',
    name: '合上不撤回未来空档，改约与明确撤回互相独立',
    operation: '预约未来空档后合上页面再开；查看空档仍是已安排并改约到另一未来时段；再明确点撤回；核对宿主 plan、双 slot 与私有库作品数。',
    expected: '合上再开后未来空档仍在且版本不变；改约旧 slot 被取消、新 slot 仍 scheduled；明确撤回后 state=cancelled、版本递增；没有任何隐藏作品。',
  }, async () => {
    return withBrowserFixture({
      viewport: { width: 1280, height: 800 }, hostOptions: { budget: { maxWallMs: 300000 } },
    }, async ({ host, opened, context }) => {
      const key = readFixtureKey(opened.base)
      const h = await newDeskPage(context, host, { markers: { 'vault-key': key } })
      const slot = await openSlotViaUI(h, host, { startOffset: 9000, duration: 60000 })
      const before = await host.admin('state')
      must(before.plan.state === 'scheduled' && before.plan.version === 1, 'future slot should be scheduled')
      await h.page.locator('#close').click()
      await h.page.locator('#rest').waitFor()
      const closed = await host.admin('state')
      must(closed.plan.state === 'scheduled' && closed.plan.version === 1 && closed.slots.length === 1,
        'closing the page must not cancel the future slot')
      await h.page.locator('#open').click()
      await h.page.locator('#home').waitFor()
      await h.page.locator('#clock').click()
      await h.page.locator('#slot[open]').waitFor()
      must((await h.page.locator('#current').innerText()).includes('已安排'), 'page should still show scheduled')
      must((await h.page.locator('#plan').innerText()).includes('保存改约'),
        'future scheduled slot should offer revise')
      const reviseStart = now() + 12000
      const reviseEnd = reviseStart + 60000
      await h.page.fill('#date', shanghai(reviseStart).slice(0, 10))
      await h.page.fill('#start', shanghai(reviseStart).slice(11, 19))
      await h.page.fill('#end', shanghai(reviseEnd).slice(11, 19))
      await h.page.locator('#plan').click()
      await h.page.locator('#slot[open]').waitFor({ state: 'hidden', timeout: 15000 })
      const afterRevise = await waitHost(host,
        (x) => x.plan.version === 2 && x.plan.state === 'scheduled' && x.slots.length === 2,
        'revise did not produce one cancelled and one scheduled slot')
      must(afterRevise.slots.some((s) => s.state === 'cancelled') &&
        afterRevise.slots.some((s) => s.state === 'scheduled'),
      'revise should cancel the old slot and schedule the new one')
      await h.page.locator('#clock').click()
      await h.page.locator('#slot[open]').waitFor()
      must((await h.page.locator('#current').innerText()).includes('已安排'),
        'revised slot should still show scheduled')
      await h.page.locator('#cancelSlot').click()
      await h.page.locator('#slot .message').waitFor()
      must((await h.page.locator('#slot .message').innerText()).includes('空档已撤回'),
        'explicit cancel of a future slot should say cancelled')
      await h.page.locator('#slot .cross').click()
      await h.page.locator('#slot').waitFor({ state: 'hidden' })
      const after = await host.admin('state')
      must(after.plan.state === 'cancelled' && after.plan.version === 3 && after.slots.length === 2,
        'explicit cancel should change state and version without extra slots')
      const snap = await host.admin('snapshot')
      must(snap.ok === true && Object.keys(snap.state.items).length === 0, 'no hidden work should exist')
      await assertClean(h)
      return {
        closedStillScheduled: true, revised: true, afterCancel: after.plan.state,
        version: after.plan.version, slots: after.slots.length, hiddenWorks: 0, slotStart: slot.start,
      }
    })
  })

  // B5：关库异常进入未决后，页面仍保留未保存草稿且不能伪报保存成功。
  await runScenario({
    id: 'B5',
    name: '关库异常进入未决后页面保留未保存草稿并拒绝保存成功',
    operation: '写者进入前预置 close_error；页面创建并保存一稿后修改正文但不保存；admin 停止写者触发关库异常；页面查空档状态、尝试保存并查草稿。',
    expected: '关库异常后状态 unresolved、作用域冻结；页面草稿保留；空档显示未决且新空档禁用、撤回隐藏；再次保存被拒而非成功。',
  }, async () => {
    return withBrowserFixture({
      viewport: { width: 1280, height: 800 }, hostOptions: { budget: { maxWallMs: 300000 } },
    }, async ({ host, opened, context }) => {
      const key = readFixtureKey(opened.base)
      const h = await newDeskPage(context, host, { markers: { 'vault-key': key } })
      await openSlotViaUI(h, host, { startOffset: 3500, duration: 60000 })
      await waitHost(host, (x) => x.plan.state === 'offered')
      await host.admin('setNextWriterFault', { fault: 'close_error' })
      await h.page.locator('#shelf').click()
      await h.page.locator('#empty').waitFor({ state: 'visible' })
      await waitHost(host, (x) => x.plan.state === 'active' && x.activeChildren.length === 1)
      await h.page.locator('#another').click()
      await h.page.fill('#title', '关库异常测试')
      await h.page.fill('#text', '第一稿')
      await h.page.locator('#save').click()
      await waitVersion(h, '第 1 版')
      await h.page.fill('#text', '关库异常前的未保存草稿')
      const st = await host.admin('state')
      await host.admin('stopSlot', { slotRef: st.plan.slotId, reason: 'revoked' })
      const frozen = await waitHost(host,
        (x) => x.plan.state === 'unresolved' && x.scopeUnresolved,
        'close_error did not leave unresolved')
      must(await h.page.inputValue('#text') === '关库异常前的未保存草稿',
        'page draft must remain after close error')
      await h.page.locator('#clock').click()
      await h.page.locator('#slot[open]').waitFor()
      const unresolvedText = await h.page.locator('#current').innerText()
      must(unresolvedText.includes('未决'), 'page should show unresolved after close error')
      must(await h.page.locator('#plan').isDisabled(), 'new slot button must be disabled')
      must(await h.page.locator('#cancelSlot').isHidden(), 'withdraw button must be hidden')
      await h.page.locator('#slot .cross').click()
      await h.page.locator('#slot').waitFor({ state: 'hidden' })
      await h.page.locator('#save').click()
      await h.page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('尚未确认'),
        null, { timeout: 10000 })
      must(await h.page.inputValue('#text') === '关库异常前的未保存草稿',
        'draft must remain after blocked save')
      const after = await host.admin('state')
      must(after.plan.state === 'unresolved' && after.scopeUnresolved,
        'unresolved must survive page save attempt')
      await assertClean(h)
      return {
        closeErrorState: frozen.plan.state, draftKept: true,
        pageUnresolved: unresolvedText, saveBlocked: true,
      }
    })
  })

  // B7：宿主崩溃并重开后，旧页面草稿仍在、旧句柄失效、未决继续冻结。
  await runScenario({
    id: 'B7',
    name: '宿主崩溃重开后旧页面保留草稿、旧句柄失效、未决继续冻结',
    operation: '页面建稿保存后编辑出未保存草稿；写者活跃时宿主崩溃；等待旧子进程退出；同一目录重开新宿主；旧页面尝试保存并查宿主未决状态。',
    expected: '新宿主恢复为 unresolved/process_lost；旧页面句柄被拒为 page_expired；页面未保存草稿仍在；页面操作不能解除未决。',
  }, async () => {
    return withBrowserFixture({
      viewport: { width: 1280, height: 800 }, hostOptions: { budget: { maxWallMs: 300000 } },
    }, async ({ root, host, opened, context }) => {
      const key = readFixtureKey(opened.base)
      let activeHost = host
      const proxy = { page: (action, payload) => activeHost.page(action, payload) }
      const h = await newDeskPage(context, proxy, { markers: { 'vault-key': key } })
      let hostB = null
      try {
        await openSlotViaUI(h, host, { startOffset: 3500, duration: 60000 })
        await waitHost(host, (x) => x.plan.state === 'offered')
        await h.page.locator('#shelf').click()
        await h.page.locator('#empty').waitFor({ state: 'visible' })
        await waitHost(host, (x) => x.plan.state === 'active' && x.activeChildren.length === 1)
        await h.page.locator('#another').click()
        await h.page.fill('#title', '宿主崩溃测试')
        await h.page.fill('#text', '崩溃前的已提交稿')
        await h.page.locator('#save').click()
        await waitVersion(h, '第 1 版')
        await h.page.fill('#text', '宿主崩溃时仍未保存的草稿')
        const before = await host.admin('state')
        const childPid = before.writer?.pid
        must(childPid, 'active writer pid missing')
        await host.crash()
        const childGone = await waitPidGone(childPid, 6000)
        must(childGone, 'private writer did not exit after host crash')
        hostB = await startHost({ root, hostApp: hostAppPath() })
        const reopened = await hostB.admin('open', { base: opened.base })
        activeHost = hostB
        must(reopened.plan.state === 'unresolved' && reopened.plan.reason === 'process_lost' &&
          reopened.scopeUnresolved === true,
        'new host should recover the crashed writer as unresolved/process_lost')
        must(await h.page.inputValue('#text') === '宿主崩溃时仍未保存的草稿',
          'old page must keep the unsaved draft after host crash')
        await h.page.locator('#save').click()
        await h.page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('页面已失效'),
          null, { timeout: 10000 })
        must(await h.page.inputValue('#text') === '宿主崩溃时仍未保存的草稿',
          'old page draft must remain after rejected save')
        const after = await hostB.admin('state')
        must(after.plan.state === 'unresolved' && after.scopeUnresolved,
          'page operation must not clear unresolved after restart')
        await assertClean(h)
        return {
          unresolvedAfterRestart: true, reason: reopened.plan.reason,
          oldPageRejected: true, draftKept: true, privateChildExited: childGone,
        }
      } finally {
        try { await hostB?.stop() } catch {}
      }
    })
  })

  // B6：浏览器侧隐私方向——旧正文与钥匙不进入页面 DOM、控制台、网络或响应。
  await runScenario({
    id: 'B6',
    name: '浏览器侧隐私：旧正文/钥匙不进入页面 DOM、控制台、外网或页面响应',
    operation: '受信 page 通道先建一件含 recANARY 正文的作品（不经浏览器读取）；浏览器页面只用目录看到标题，再新建另一件；扫描页面 DOM、控制台、外部请求和所有页面响应。',
    expected: '旧正文与钥匙不出现在浏览器页面 DOM、控制台、外网请求、网络或页面响应；响应不含授权引用/证明/钥匙字段；只有合成普通标题可见。',
  }, async () => {
    return withBrowserFixture({
      viewport: { width: 1280, height: 800 }, hostOptions: { budget: { maxWallMs: 300000 } },
    }, async ({ host, opened, context }) => {
      const key = readFixtureKey(opened.base)
      const c = 'SYNTHETIC_BROWSER_PRIV_' + randomUUID().slice(0, 8).toUpperCase()
      const recoveryTitle = c + '_RECOVERY_TITLE'
      const recoveryBody = c + '_RECOVERY_BODY'
      const titleB = c + '_B'
      const bodyB = c + '_BODY_B'
      // 受信 page 通道先预约并建旧正文作品，不读回正文；随后浏览器页面才打开。
      const trusted = await host.page('attach')
      must(trusted.ok === true, 'trusted page attach failed')
      const now0 = now()
      const ts = await host.page('invoke', {
        handle: trusted.handle, name: 'time_set', args: {
          baseVersion: 0, startMs: now0 + 1200, endMs: now0 + 60000, operationId: randomUUID(),
        },
      })
      must(ts.ok === true, 'trusted schedule failed')
      await waitHost(host, (x) => x.plan.state === 'offered')
      const made = await host.page('invoke', {
        handle: trusted.handle, name: 'workspace_create', args: {
          title: recoveryTitle, text: recoveryBody, operationId: randomUUID(),
        },
      })
      must(made.ok === true, 'trusted create failed')
      await waitHost(host, (x) => x.plan.state === 'active' && x.activeChildren.length === 1)

      const h = await newDeskPage(context, host, { markers: { 'vault-key': key, 'recovery-body': recoveryBody } })
      await h.page.locator('#shelf').click()
      await h.page.locator('.entry').first().waitFor()
      const shelfTitles = await h.page.locator('.entry strong').allTextContents()
      must(shelfTitles.includes(recoveryTitle), 'recovery work title should be visible as directory metadata')
      await h.page.locator('#another').click()
      await h.page.fill('#title', titleB)
      await h.page.fill('#text', bodyB)
      await h.page.locator('#save').click()
      await waitVersion(h, '第 1 版')
      const visible = await h.page.locator('body').innerText()
      must(!visible.includes(recoveryBody), 'recovery body must not appear in page DOM')
      must(!visible.includes(key), 'vault key must not appear in page DOM')
      const allConsole = [...h.consoleMessages, ...h.errors].join('\n')
      must(!allConsole.includes(recoveryBody) && !allConsole.includes(key),
        'console must not contain recovery body or key')
      must(h.requests.every((u) => !u.includes(key) && !u.includes(recoveryBody)),
        'external requests must not contain key or recovery body')
      must(h.responseViolations.length === 0,
        'page response must not contain key, recovery body or control fields: ' + J(h.responseViolations))
      const st = await host.admin('state')
      await host.admin('stopSlot', { slotRef: st.plan.slotId, reason: 'revoked' })
      await waitHost(host, (x) => x.plan.state === 'closed' && x.activeChildren.length === 0)
      await assertClean(h)
      return {
        recoveryBodyInDom: false, keyInDom: false, keyInConsole: false,
        externalRequests: 0, responseViolations: 0, shelfTitlesVisible: 1,
        pageCreatedNewWork: true,
      }
    })
  })

  console.log('RESULT_JSON ' + J({
    suite: 'browser-verify.mjs', startedAt, node: process.version,
    browser: await browser.version(), playwrightEntry, edgeExe,
    passed: results.filter((r) => r.result === 'PASS').length,
    failed: failures.length, checks: results,
  }))
  process.exitCode = failures.length ? 1 : 0
} finally {
  try { await browser?.close() } catch {}
}
