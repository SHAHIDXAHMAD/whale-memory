// 留白书桌 · 前端正式接线隔离候选：后端/进程/IPC 自测。
// 真实隔离宿主进程由 host-runner.mjs 启动；私有写者与执行守卫都在独立子进程。
// 所有材料为合成虚构材料，使用全新临时目录，不接触真实 QQ、模型、身份或私人数据。
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import {
  startHost, makeTempRoot, removeRoot, waitFor, hostAppPath, sleep,
} from './test-harness.mjs'

const results = []
const failures = []
const startedAt = new Date().toISOString()
const must = (cond, message) => { if (!cond) throw Error(message) }
const J = (value) => JSON.stringify(value)
const now = () => Date.now()
const t = () => new Date().toISOString().slice(0, 19)

function canaries() {
  const base = 'SYNTHETIC_FRONT_PRIV_' + randomUUID().slice(0, 8).toUpperCase()
  return {
    titleA: base + '_TITLE_A',
    bodyA: base + '_BODY_A',
    titleB: base + '_TITLE_B',
    bodyB: base + '_BODY_B',
    label: base,
  }
}

function readFixtureKey(base) {
  try {
    return JSON.parse(fs.readFileSync(path.join(base, 'fixture-environment.json'), 'utf8')).key ?? null
  } catch { return null }
}

function filesUnder(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { recursive: true })
    .map((name) => path.join(dir, name))
    .filter((file) => { try { return fs.lstatSync(file).isFile() } catch { return false } })
}

function snapshotTree(dir) {
  const out = {}
  if (!fs.existsSync(dir)) return out
  for (const file of filesUnder(dir).sort()) {
    const rel = path.relative(dir, file).replaceAll('\\', '/')
    const st = fs.lstatSync(file, { bigint: true })
    out[rel] = {
      sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
      mtimeNs: st.mtimeNs.toString(),
    }
  }
  return out
}

function scanFiles(dir, markers) {
  const hits = []
  for (const file of filesUnder(dir)) {
    const bytes = fs.readFileSync(file)
    for (const [label, value] of Object.entries(markers)) {
      if (!value) continue
      if (bytes.includes(Buffer.from(value, 'utf8')) ||
          bytes.includes(Buffer.from(value, 'utf16le'))) hits.push({ label, file: path.relative(dir, file) })
    }
  }
  return hits
}

function scanText(text, markers) {
  const hits = []
  for (const [label, value] of Object.entries(markers)) {
    if (!value) continue
    if (text.includes(value)) hits.push(label)
  }
  return hits
}

function markersFrom({ key, canaries: c, extra = {} }) {
  return {
    'vault-key': key,
    'titleA': c?.titleA, 'bodyA': c?.bodyA, 'titleB': c?.titleB, 'bodyB': c?.bodyB,
    ...extra,
  }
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

async function withFixture(options, fn) {
  const root = makeTempRoot('fd-verify-')
  let host = null
  try {
    host = await startHost({ root, hostApp: hostAppPath() })
    const opened = await host.admin('open', { options: options ?? {} })
    return await fn({ root, host, opened })
  } finally {
    try { await host?.stop() } catch {}
    removeRoot(root)
  }
}

async function attach(host) {
  const r = await host.page('attach')
  must(r?.ok === true && typeof r.handle === 'string', 'attach failed: ' + J(r))
  return r.handle
}

async function invoke(host, handle, name, args = {}) {
  return host.page('invoke', { handle, name, args })
}

async function timeSet(host, handle, { baseVersion, startOffset = 800, duration = 30000, token = randomUUID() } = {}) {
  const start = now() + startOffset
  const end = start + duration
  const res = await invoke(host, handle, 'time_set', {
    baseVersion, startMs: start, endMs: end, operationId: token,
  })
  return { res, start, end, token }
}

async function waitPlan(host, predicate, message = 'plan wait timeout', timeoutMs = 10000) {
  return waitFor(async () => {
    const st = await host.admin('state')
    return predicate(st) ? st : null
  }, { timeoutMs, message })
}

const waitOffered = (host, timeoutMs = 10000) =>
  waitPlan(host, (st) => st.plan.state === 'offered', 'slot did not become offered', timeoutMs)

const waitClosed = (host, timeoutMs = 10000) =>
  waitPlan(host, (st) => st.plan.state === 'closed' && st.activeChildren.length === 0,
    'slot did not close and release writer', timeoutMs)

function currentSlot(state) {
  return state.plan.slotId ? state.slots.find((s) => s.id === state.plan.slotId) ?? null : null
}

function offeredCount(state, grantRef) {
  return state.slots.filter((s) => s.grant_ref === grantRef && s.offered_at !== null && s.offered_at !== undefined).length
}

function alive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

async function waitPidGone(pid, timeoutMs = 6000) {
  const started = now()
  while (now() - started < timeoutMs) {
    if (!alive(pid)) return true
    await sleep(50)
  }
  return false
}

async function openHostAt(root, base) {
  const host = await startHost({ root, hostApp: hostAppPath() })
  try {
    const state = await host.admin('open', base ? { base } : { options: {} })
    return { host, state }
  } catch (error) {
    try { await host.stop() } catch {}
    throw error
  }
}

// V0：真实宿主加载、默认停用、页面白名单、无操作不产生业务数据。
await runScenario({
  id: 'V0',
  name: '真实隔离宿主加载与页面白名单；无操作零业务数据',
  operation: '启动真实宿主并只经 page 通道 attach、time_read 与非法方法/额外字段探测；不执行写操作。',
  expected: '默认停用且激活后无公共工具；未知方法、额外字段、伪造页面句柄均拒绝；计划、作品与待确认稿保持空。',
}, async () => {
  const actual = {}
  await withFixture({}, async ({ host, opened }) => {
    actual.defaultDisabled = opened.defaultDisabled === true
    must(opened.defaultDisabled === true, 'plugin should be disabled before enable')
    must(opened.plan.state === 'none' && opened.slots.length === 0 && opened.pageCount === 0,
      'fresh host should have no plan, slot or page')
    const snap0 = await host.admin('snapshot')
    must(snap0.ok && Object.keys(snap0.state.items).length === 0 && snap0.pending.length === 0,
      'fresh vault should be empty: ' + J(snap0))

    const handle = await attach(host)
    for (const name of ['openFixture', 'admin', '__admin', 'page_close', 'workspace_delete',
      'time_reset', 'read_vault', 'resolve']) {
      const r = await invoke(host, handle, name, {})
      must(r.ok === false && r.code === 'invalid', `method ${name} should be rejected: ${J(r)}`)
    }
    actual.rejectedMethods = 8

    const base = now()
    const extra = await invoke(host, handle, 'time_set', {
      baseVersion: 0, startMs: base + 5000, endMs: base + 6000,
      operationId: randomUUID(), scope: 'synthetic-spoof',
    })
    must(extra.ok === false && extra.code === 'invalid', 'scope field must be rejected: ' + J(extra))
    const extra2 = await invoke(host, handle, 'workspace_list', { grantRef: 'spoof' })
    must(extra2.ok === false && extra2.code === 'invalid', 'grantRef field must be rejected: ' + J(extra2))
    const extra3 = await invoke(host, handle, 'workspace_read', {
      itemId: 'it_' + '0'.repeat(16), proof: 'spoof',
    })
    must(extra3.ok === false && extra3.code === 'invalid', 'proof field must be rejected: ' + J(extra3))
    actual.rejectedExtraFields = 3

    const bogus = await invoke(host, 'pg_not-a-real-page', 'time_read', {})
    must(bogus.ok === false && bogus.code === 'page_expired', 'forged page handle must be rejected')
    const tr = await invoke(host, handle, 'time_read', {})
    must(tr.ok === true && tr.state === 'none' && tr.version === 0, 'time_read should show empty plan')
    const st = await host.admin('state')
    must(st.slots.length === 0 && st.plan.state === 'none' && st.pageCount === 1,
      'attach/time_read must not create slots or data')
    const snap1 = await host.admin('snapshot')
    must(snap1.ok && Object.keys(snap1.state.items).length === 0 && snap1.pending.length === 0,
      'attach/time_read must leave vault empty')
    actual.noOp = '0 slots, 0 items, 0 pending'
    actual.pageSurface = 'page_expired for forged handle; 8 disallowed methods; 3 extra-field probes rejected'
  })
  return actual
})

// F1：页面预约→真实墙钟开放→进入→读/写→真实截止收尾，最后只读核对。
await runScenario({
  id: 'F1',
  name: '页面预约、真实墙钟开放、进入、读写、截止收尾',
  operation: '页面通道 time_set 预约近未来空档；在真实宿主墙钟下等待 offered；workspace_create/read/list；等待截止；admin 只读核验与私有库快照。',
  expected: '开放时间不早于开始；进入后有且只有一个真实私有子进程；读回逐字一致；写者持锁时核验 indeterminate，截止后 closed 且核验 match，作品在宿主私有库可见。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host, opened }) => {
    const actual = {}
    const handle = await attach(host)
    const title = 'SYNTHETIC_F1_TITLE_' + randomUUID().slice(0, 8)
    const body = 'SYNTHETIC_F1_BODY_' + randomUUID().slice(0, 8) + '\n第二行\n'
    const key = readFixtureKey(opened.base)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 3500 })
    must(s.res.ok === true && s.res.version === 1 && s.res.state === 'scheduled',
      'time_set should schedule: ' + J(s.res))
    const offered = await waitOffered(host)
    const slot = currentSlot(offered)
    must(slot && slot.state === 'offered', 'offered slot missing')
    must(slot.offered_at >= slot.starts, 'offer must not precede real wall-clock start')
    actual.scheduledAt = slot.created_at
    actual.starts = slot.starts
    actual.offeredAt = slot.offered_at
    must(offered.activeChildren.length === 0, 'no writer before entry')

    const create = await invoke(host, handle, 'workspace_create', {
      title, text: body, operationId: randomUUID(),
    })
    must(create.ok === true && typeof create.itemId === 'string', 'create should succeed: ' + J(create))
    const active = await host.admin('state')
    must(active.plan.state === 'active' && active.activeChildren.length === 1,
      'entry should create exactly one tracked writer')
    must(active.writer && active.writer.pid !== active.hostPid, 'writer must be a separate process')
    actual.entered = true
    actual.privatePid = active.writer.pid
    actual.hostPid = active.hostPid

    const childBeforeRead = await host.admin('childMessages')
    const privateLeak = scanText(J(childBeforeRead), markersFrom({ key, canaries: null,
      extra: { title, body } }))
    must(privateLeak.length === 0, 'create-only private return leaked content or key: ' + J(privateLeak))
    actual.createOnlyPrivateLeak = false

    const verifyActive = await host.admin('verify')
    must(verifyActive.verdict === 'indeterminate' &&
      (verifyActive.reasons ?? []).includes('writer_locked'),
      'verify while writer holds lock must be indeterminate: ' + J(verifyActive))
    actual.verifyActive = { verdict: verifyActive.verdict, reasons: verifyActive.reasons }

    const read = await invoke(host, handle, 'workspace_read', { itemId: create.itemId })
    must(read.ok === true && read.title === title && read.text === body,
      'read must return exactly what was written')
    const list = await invoke(host, handle, 'workspace_list', {})
    must(list.ok === true && list.items.some((it) => it.itemId === create.itemId && it.title === title),
      'list must contain the created item')
    actual.readBack = true
    actual.listContains = true

    const closed = await waitClosed(host, 9000)
    const slotClosed = currentSlot(closed)
    must(slotClosed && slotClosed.state === 'closed', 'slot should close at deadline')
    must(slotClosed.closed_at >= slot.ends, 'closure should not precede the wall-clock end')
    actual.closedAt = slotClosed.closed_at
    actual.ends = slot.ends

    const verifyDone = await host.admin('verify')
    must(verifyDone.verdict === 'match' && verifyDone.treeStable === true,
      'verify after close must match and be tree-stable: ' + J(verifyDone))
    actual.verifyDone = {
      verdict: verifyDone.verdict, filesStable: verifyDone.filesStable,
      treeStable: verifyDone.treeStable, counts: verifyDone.counts,
    }
    const snap = await host.admin('snapshot')
    must(snap.ok === true && snap.state.items[create.itemId]?.versions?.[0]?.text === body,
      'private vault must contain the written work')
    actual.privateVaultTextMatch = true
    const tr = await invoke(host, handle, 'time_read', {})
    must(tr.state === 'closed', 'page time_read should expose closed after deadline')
    must(tr.writerExited === true, 'page should see writer exited after close')
    return actual
  })
})

// F2：同号重复、回执丢失原样重试、换内容同号拒绝。
await runScenario({
  id: 'F2',
  name: '写操作重复提交、丢失回执原样重试、换内容同号拒绝',
  operation: '同一机会内重复提交同号保存、丢弃一次写回执后原样重试、再用同号换内容；用受信核验与私有库快照核对。',
  expected: '重复与重试不重复创建、不重复增版；换内容同号返回 operation_conflict；最终只多出应有的三个版本，核验 match。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const actual = {}
    const handle = await attach(host)
    const title = 'SYNTHETIC_F2_TITLE'
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'schedule failed: ' + J(s.res))
    await waitOffered(host)
    const createToken = randomUUID()
    const create = await invoke(host, handle, 'workspace_create', {
      title, text: '第一稿', operationId: createToken,
    })
    must(create.ok === true, 'create failed: ' + J(create))
    const itemId = create.itemId
    const read1 = await invoke(host, handle, 'workspace_read', { itemId })
    must(read1.ok === true && read1.version === 1 && read1.revision === 1, 'read v1 failed')

    const save = {
      itemId, baseRevision: 1, baseVersion: 1, text: '第二稿', operationId: randomUUID(),
    }
    const first = await invoke(host, handle, 'workspace_save', save)
    must(first.ok === true && first.version === 2 && first.revision === 2 && first.unchanged === false,
      'first save failed: ' + J(first))
    const repeated = await invoke(host, handle, 'workspace_save', save)
    must(repeated.ok === true && repeated.version === 2 && repeated.revision === 2,
      'duplicate save should return original receipt: ' + J(repeated))
    actual.duplicateSave = 'same receipt, no extra revision'

    const read2 = await invoke(host, handle, 'workspace_read', { itemId })
    must(read2.ok === true && read2.version === 2 && read2.revision === 2 && read2.text === '第二稿',
      'read v2 failed')
    const arm = await host.admin('armDropNextWrite')
    must(arm.ok === true && arm.armed === true, 'drop fault not armed')
    const lostToken = randomUUID()
    const lostArgs = {
      itemId, baseRevision: 2, baseVersion: 2, text: '第三稿', operationId: lostToken,
    }
    const lost = await invoke(host, handle, 'workspace_save', lostArgs)
    must(lost.ok === false && lost.code === 'storage_error',
      'dropped receipt should be reported unconfirmed: ' + J(lost))
    const retried = await invoke(host, handle, 'workspace_save', lostArgs)
    must(retried.ok === true && retried.version === 3 && retried.revision === 3,
      'same-operation retry after lost receipt should succeed once: ' + J(retried))
    actual.lostReceipt = 'storage_error then same receipt'

    const changed = await invoke(host, handle, 'workspace_save', {
      itemId, baseRevision: 3, baseVersion: 3, text: '换了内容', operationId: lostToken,
    })
    must(changed.ok === false && changed.code === 'operation_conflict',
      'same operation id with changed content must be rejected: ' + J(changed))
    actual.changedSameToken = changed.code

    const dupCreate = await invoke(host, handle, 'workspace_create', {
      title, text: '第一稿', operationId: createToken,
    })
    must(dupCreate.ok === true && dupCreate.itemId === itemId,
      'duplicate create should return original item: ' + J(dupCreate))
    const changedCreate = await invoke(host, handle, 'workspace_create', {
      title, text: '换了内容', operationId: createToken,
    })
    must(changedCreate.ok === false && changedCreate.code === 'operation_conflict',
      'same create token with changed content must be rejected')
    actual.duplicateCreate = 'same itemId, changed payload rejected'

    const st = await host.admin('state')
    const stop = await host.admin('stopSlot', { slotRef: st.plan.slotId, reason: 'revoked' })
    must(stop.res?.result === 'accepted', 'stop failed: ' + J(stop))
    await waitClosed(host)
    const snap = await host.admin('snapshot')
    const item = snap.state.items[itemId]
    must(snap.ok === true && item && item.versions.length === 3 && item.version === 3,
      'final item should have exactly three versions: ' + J(item && {
        versions: item.versions?.length, version: item.version,
      }))
    must(item.versions.map((v) => v.text).join('|') === '第一稿|第二稿|第三稿', 'version texts wrong')
    const verify = await host.admin('verify')
    must(verify.verdict === 'match' && verify.counts.confirmed === 3,
      'verify should confirm exactly three writes: ' + J(verify))
    actual.finalVersions = 3
    actual.verify = { verdict: verify.verdict, counts: verify.counts }
    return actual
  })
})

// F3：撤销受理后立即保存为 0；旧页面句柄失效。
await runScenario({
  id: 'F3',
  name: '撤销受理后立即保存新增写为 0，旧页面句柄失效',
  operation: '写者活跃时 admin 停止机会；立即用同一页面句柄保存；再关闭页面句柄并尝试旧句柄；等写者退出后核对版本数和只读核验。',
  expected: '停止状态进入 closing，写者在退出前仍被跟踪；立即保存被拒绝；旧页面句柄返回 page_expired；最终只有创建版本，核验 match。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const actual = {}
    const handle = await attach(host)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'schedule failed')
    await waitOffered(host)
    const create = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F3', text: '初始稿', operationId: randomUUID(),
    })
    must(create.ok === true, 'create failed')
    const read = await invoke(host, handle, 'workspace_read', { itemId: create.itemId })
    must(read.ok === true && read.version === 1, 'read failed')
    const beforeStop = await host.admin('state')
    const slotRef = beforeStop.plan.slotId
    const stop = await host.admin('stopSlot', { slotRef, reason: 'revoked' })
    must(stop.res?.result === 'accepted', 'stop should be accepted: ' + J(stop))
    const immediate = await host.admin('state')
    must(immediate.plan.state === 'closing' || immediate.plan.state === 'closed',
      'stop should make the slot closing/closed: ' + immediate.plan.state)
    const tracked = immediate.activeChildren.includes(slotRef)
    if (immediate.plan.state === 'closing' && immediate.writer?.alive) {
      must(tracked, 'a live writer must remain tracked while closing')
    }
    actual.trackedImmediatelyAfterStop = tracked
    actual.stateImmediatelyAfterStop = immediate.plan.state

    const late = await invoke(host, handle, 'workspace_save', {
      itemId: create.itemId, baseRevision: 1, baseVersion: 1, text: '撤销后保存',
      operationId: randomUUID(),
    })
    must(late.ok === false && ['closing', 'no_opportunity'].includes(late.code),
      'save after stop MUST fail: ' + J(late))
    actual.immediateSave = late.code
    await host.page('close', { handle })
    const old = await invoke(host, handle, 'time_read', {})
    must(old.ok === false && old.code === 'page_expired', 'old page handle must be expired')
    actual.oldPage = old.code

    await waitClosed(host)
    const snap = await host.admin('snapshot')
    const item = snap.state.items[create.itemId]
    must(snap.ok === true && item.versions.length === 1 && item.version === 1,
      'no new version may be written after accepted stop')
    const verify = await host.admin('verify')
    must(verify.verdict === 'match' && verify.counts.confirmed === 1,
      'verify should confirm only the first create: ' + J(verify))
    actual.finalVersions = 1
    actual.verify = { verdict: verify.verdict, counts: verify.counts }
    return actual
  })
})

// F4：同一机会重复进入/启动只有一个被跟踪写者。
await runScenario({
  id: 'F4',
  name: '同一机会重复进入或启动只能有一个被跟踪写者',
  operation: '页面首次动作进入并启动一个写者后，admin 再尝试 enter/start；第二个页面句柄并发读取；停止后立即观察跟踪表。',
  expected: '重复 enter 被拒、重复 start 返回 already_tracked；两个页面的并发读取仍只共享一个子进程；写者退出前仍被跟踪。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const actual = {}
    const h1 = await attach(host)
    const s = await timeSet(host, h1, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'schedule failed')
    await waitOffered(host)
    const create = await invoke(host, h1, 'workspace_create', {
      title: 'SYNTHETIC_F4', text: '一稿', operationId: randomUUID(),
    })
    must(create.ok === true, 'create failed')
    const active = await host.admin('state')
    must(active.activeChildren.length === 1 && active.writer, 'one writer expected')
    const pid = active.writer.pid
    const again = await host.admin('tryEnter')
    must(again.result === 'denied', 'second enter must be denied: ' + J(again))
    const secondStart = await host.admin('tryStart')
    must(secondStart.code === 'already_tracked', 'second start must be refused: ' + J(secondStart))
    actual.duplicateEnter = again.result
    actual.duplicateStart = secondStart.code

    const h2 = await attach(host)
    const [l1, l2] = await Promise.all([
      invoke(host, h1, 'workspace_list', {}), invoke(host, h2, 'workspace_list', {}),
    ])
    must(l1.ok === true && l2.ok === true, 'concurrent list must both succeed')
    const after = await host.admin('state')
    must(after.activeChildren.length === 1 && after.writer.pid === pid,
      'concurrent pages must keep exactly one writer process')
    actual.singleWriter = { activeChildren: after.activeChildren.length, pid }

    const stop = await host.admin('stopSlot', { slotRef: after.plan.slotId, reason: 'revoked' })
    must(stop.res?.result === 'accepted', 'stop failed')
    const closing = await host.admin('state')
    const tracked = closing.activeChildren.includes(after.plan.slotId)
    if (closing.plan.state === 'closing' && closing.writer?.alive) {
      must(tracked, 'writer must remain tracked until exit')
    }
    actual.trackedWhileWriteActive = tracked
    await waitClosed(host)
    actual.closed = true
    return actual
  })
})

// F5：崩溃留下 unresolved/process_lost；停止与撤权不解除；新预约仍被拒；旧 epoch 不被替换。
await runScenario({
  id: 'F5',
  name: '写者崩溃留下 unresolved 后停止/撤权不解除，新预约仍被拒，旧 epoch 不被替换',
  operation: '写者活跃时强制杀死私有子进程；随后尝试 time_set、workspace_create、time_cancel、stopSlot、stopGrant，并比较控制库 epoch 与只读核验。',
  expected: '状态为 unresolved/process_lost 且作用域冻结；所有新写/新预约被拒；停止与撤权均返回/保留 unresolved；控制库旧 epoch 原值不变；只读核验 indeterminate。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host, opened }) => {
    const actual = {}
    const handle = await attach(host)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'schedule failed')
    await waitOffered(host)
    const create = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F5', text: '崩溃前已提交', operationId: randomUUID(),
    })
    must(create.ok === true, 'create failed')
    const before = await host.admin('state')
    const epoch0 = await host.admin('epoch')
    must(epoch0.ok === true && typeof epoch0.epoch === 'string' && epoch0.epoch.length > 0,
      'active writer should hold an epoch: ' + J(epoch0))
    const killed = await host.admin('killChild')
    must(killed.ok === true, 'killChild failed: ' + J(killed))
    const frozen = await waitPlan(host,
      (st) => st.plan.state === 'unresolved' && st.scopeUnresolved === true,
      'slot did not become unresolved after killed writer', 8000)
    must(frozen.activeChildren.length === 0, 'killed child should not remain tracked')
    must(frozen.plan.reason === 'process_lost', 'reason should be process_lost: ' + frozen.plan.reason)
    actual.afterCrash = { state: frozen.plan.state, reason: frozen.plan.reason, activeChildren: 0 }

    const epoch1 = await host.admin('epoch')
    must(epoch1.ok === true && epoch1.epoch === epoch0.epoch, 'old epoch must not be replaced')
    actual.oldEpochPreserved = true

    const newSlot = await invoke(host, handle, 'time_set', {
      baseVersion: frozen.plan.version, startMs: now() + 1500, endMs: now() + 2500,
      operationId: randomUUID(),
    })
    must(newSlot.ok === false && newSlot.code === 'unresolved',
      'new time_set must be blocked by unresolved: ' + J(newSlot))
    const newWrite = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F5_BLOCKED', text: '不可写', operationId: randomUUID(),
    })
    must(newWrite.ok === false && newWrite.code === 'unresolved',
      'workspace write must be blocked by unresolved: ' + J(newWrite))
    const cancel = await invoke(host, handle, 'time_cancel', {
      baseVersion: frozen.plan.version, operationId: randomUUID(),
    })
    must(cancel.ok === false && cancel.code === 'unresolved',
      'time_cancel must not clear unresolved: ' + J(cancel))
    actual.pageBlocked = { time_set: newSlot.code, workspace_create: newWrite.code, time_cancel: cancel.code }

    const stopSlot = await host.admin('stopSlot', { slotRef: before.plan.slotId, reason: 'revoked' })
    must(stopSlot.res?.result === 'unresolved', 'stopSlot must report unresolved, not clear it: ' + J(stopSlot))
    const afterStop = await host.admin('state')
    must(afterStop.plan.state === 'unresolved' && afterStop.scopeUnresolved === true,
      'unresolved must survive stopSlot')
    const grantRef = before.planRow.grant_ref
    const stopGrant = await host.admin('stopGrant', { grantRef, reason: 'revoked' })
    must(stopGrant.res?.ok === true, 'stopGrant failed: ' + J(stopGrant))
    const afterGrant = await host.admin('state')
    must(afterGrant.plan.state === 'unresolved' && afterGrant.scopeUnresolved === true,
      'unresolved must survive granting revocation')
    const epoch2 = await host.admin('epoch')
    must(epoch2.ok === true && epoch2.epoch === epoch0.epoch, 'epoch must remain unchanged')
    actual.stopResults = {
      stopSlot: stopSlot.res?.result ?? null,
      stopGrant: stopGrant.res?.result ?? null,
      stateAfter: afterGrant.plan.state,
    }

    const verify = await host.admin('verify')
    must(verify.verdict === 'indeterminate' && (verify.reasons ?? []).includes('epoch_open'),
      'verify with open epoch must be indeterminate: ' + J(verify))
    actual.verifyAfterCrash = { verdict: verify.verdict, reasons: verify.reasons }
    return actual
  })
})

// F6：旧页面、旧证明、旧请求键、已消费操作号不能覆盖新状态。
await runScenario({
  id: 'F6',
  name: '旧页面、旧证明、旧请求键和已消费操作号不能覆盖新状态',
  operation: '第一机会写着一个操作号并取得 proof/请求键；关闭机会与旧页面；新机会再尝试旧 proof、旧请求键、旧页面句柄与已消费操作号。',
  expected: '旧页面 page_expired；旧 proof 被拒；旧请求键换窗口返回 request_conflict；已消费操作号返回 operation_conflict 且私有库不新增作品。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const actual = {}
    const h1 = await attach(host)
    const s1 = await timeSet(host, h1, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s1.res.ok === true, 'first schedule failed')
    await waitOffered(host)
    const oldToken = randomUUID()
    const create = await invoke(host, h1, 'workspace_create', {
      title: 'SYNTHETIC_F6_OLD', text: '旧机会的稿', operationId: oldToken,
    })
    must(create.ok === true, 'create failed')
    const oldProof = (await host.admin('lastProof')).proof
    must(oldProof && typeof oldProof === 'object' && typeof oldProof.sig === 'string' &&
      oldProof.slotId === (await host.admin('state')).plan.slotId,
    'old proof missing or not bound to the first slot')
    const st1 = await host.admin('state')
    const slot1 = st1.plan.slotId
    await host.admin('stopSlot', { slotRef: slot1, reason: 'revoked' })
    await waitClosed(host)
    await host.page('close', { handle: h1 })
    const oldPage = await invoke(host, h1, 'time_read', {})
    must(oldPage.ok === false && oldPage.code === 'page_expired', 'old page handle must be rejected')
    actual.oldPage = oldPage.code

    const h2 = await attach(host)
    const afterFirst = await host.admin('state')
    const s2 = await timeSet(host, h2, {
      baseVersion: afterFirst.plan.version, startOffset: 1200, duration: 30000,
    })
    must(s2.res.ok === true, 'second schedule failed: ' + J(s2.res))
    const st2 = await waitOffered(host)
    const slot2 = st2.plan.slotId
    const entry = await host.admin('enterWithProof', { slotRef: slot2, proof: oldProof })
    must(entry.result === 'denied', 'old proof must be denied: ' + J(entry))
    actual.oldProof = { result: entry.result, reason: entry.reason ?? null }

    const key = (await host.admin('timeKey', { token: s2.token })).key
    must(typeof key === 'string' && key.length > 0, 'derived request key missing')
    const oldReq = await host.admin('schedule', {
      grantRef: afterFirst.planRow.grant_ref,
      from: now() + 5000, until: now() + 6000, requestKey: key,
    })
    must(oldReq.ok === false && oldReq.code === 'request_conflict',
      'old request key with different window must conflict: ' + J(oldReq))
    actual.oldRequestKey = oldReq.code ?? 'accepted'

    const enterNow = await invoke(host, h2, 'workspace_list', {})
    must(enterNow.ok === true, 'second page should still enter normally')
    const consumed = await invoke(host, h2, 'workspace_create', {
      title: 'SYNTHETIC_F6_OLD', text: '旧机会的稿', operationId: oldToken,
    })
    must(consumed.ok === false && consumed.code === 'operation_conflict',
      'consumed operation id must not write in new opportunity: ' + J(consumed))
    actual.consumedToken = consumed.code
    const afterConsumed = await host.admin('state')
    must(afterConsumed.plan.state === 'active', 'writer should be active')
    await host.admin('stopSlot', { slotRef: slot2, reason: 'revoked' })
    await waitClosed(host)
    const snap = await host.admin('snapshot')
    must(snap.ok === true && Object.keys(snap.state.items).length === 1,
      'new opportunity must not gain a second item from the old token: ' + J(Object.keys(snap.state.items)))
    const verify = await host.admin('verify')
    must(verify.verdict === 'match', 'verify should match with no writes in second opportunity: ' + J(verify))
    actual.itemsAfter = 1
    actual.verify = verify.verdict
    return actual
  })
})

// F7：maxOpportunities: 1 时实际开放最多 1 次，无论提前排期或页面重试。
await runScenario({
  id: 'F7',
  name: 'maxOpportunities=1 时无论提前改约或页面重试实际只开放 1 次',
  operation: '授权 maxOpportunities=1；先预约再在到点前改约；同号重试；等待唯一一次 offered 结束；再预约新空档并同号重试。',
  expected: '只有最终空档被 actual offer；改约未增加 offer；新预约和重试均返回 quota；总 offer 计数保持 1。',
}, async () => {
  const actual = {}
  await withFixture({ maxOpportunities: 1, budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const handle = await attach(host)
    const s0 = await timeSet(host, handle, { baseVersion: 0, startOffset: 1500, duration: 500 })
    must(s0.res.ok === true, 'initial schedule failed')
    const s1 = await timeSet(host, handle, {
      baseVersion: s0.res.version, startOffset: 1900, duration: 500,
    })
    must(s1.res.ok === true, 'revise failed: ' + J(s1.res))
    const exactRetry = await invoke(host, handle, 'time_set', {
      baseVersion: s0.res.version, startMs: s1.start, endMs: s1.end, operationId: s1.token,
    })
    must(exactRetry.ok === true && exactRetry.version === 2, 'same time token retry should be cached')
    const scheduled = await host.admin('state')
    const grantRef = scheduled.planRow.grant_ref
    must(scheduled.slots.length === 2, 'revise should leave one cancelled and one scheduled slot')
    const firstOffer = await waitOffered(host, 9000)
    must(firstOffer.plan.state === 'offered', 'final slot should be offered')
    await waitPlan(host, (st) => st.plan.state === 'not_entered',
      'offered slot should end unentered', 6000)
    const offeredAfter = await host.admin('state')
    must(offeredCount(offeredAfter, grantRef) === 1, 'actual offers must be exactly 1')
    const next = await timeSet(host, handle, {
      baseVersion: offeredAfter.plan.version, startOffset: 1000, duration: 500,
    })
    must(next.res.ok === false && next.res.code === 'quota',
      'new schedule after quota must be refused: ' + J(next.res))
    const nextRetry = await invoke(host, handle, 'time_set', {
      baseVersion: offeredAfter.plan.version, startMs: next.start, endMs: next.end,
      operationId: next.token,
    })
    must(nextRetry.ok === false && nextRetry.code === 'quota', 'quota retry should stay refused')
    const final = await host.admin('state')
    must(final.slots.length === 2 && offeredCount(final, grantRef) === 1,
      'retry/quota must not create or offer another slot')
    actual.offers = offeredCount(final, grantRef)
    actual.newSchedule = next.res.code
    actual.retry = nextRetry.code
    actual.slots = final.slots.length
  })
  return actual
})

// F8：短 maxWallMs 截止后闭合、写者断开；未 start 的机会也收尾。
await runScenario({
  id: 'F8',
  name: '短 maxWallMs 截止后闭合且写者断开；未 start 的机会也收尾',
  operation: '授权 maxWallMs=1200ms；进入写者后等待短截止；再预约一个空档但不进入，等待真实墙钟结束。',
  expected: '第一个机会在短截止后 closed、活动子进程为 0；第二个机会到点 offered 后不进入，结束后收尾为 not_entered。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 1200 } }, async ({ host }) => {
    const actual = {}
    const handle = await attach(host)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 8000 })
    must(s.res.ok === true, 'schedule failed')
    await waitOffered(host)
    const create = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F8', text: '短截止前写', operationId: randomUUID(),
    })
    must(create.ok === true, 'create before short deadline failed: ' + J(create))
    const active = await host.admin('state')
    const slot = currentSlot(active)
    must(slot && slot.deadline - slot.entered_at <= 1300,
      'grant maxWallMs should cap the writer deadline: ' + J(slot && {
        deadline: slot.deadline, entered_at: slot.entered_at,
      }))
    actual.writerDeadlineMs = slot.deadline - slot.entered_at
    const closed = await waitClosed(host, 8000)
    must(closed.plan.state === 'closed' && closed.activeChildren.length === 0,
      'short deadline should close and disconnect the writer')
    actual.first = 'closed with 0 active children'
    const tr1 = await invoke(host, handle, 'time_read', {})
    must(tr1.state === 'closed' && tr1.writerExited === true, 'page should see closed/writer exited')
    const verify = await host.admin('verify')
    must(verify.verdict === 'match', 'short-deadline write should verify: ' + J(verify))

    const s2 = await timeSet(host, handle, {
      baseVersion: closed.plan.version, startOffset: 800, duration: 1200,
    })
    must(s2.res.ok === true, 'second schedule failed')
    const offered = await waitOffered(host, 5000)
    must(offered.activeChildren.length === 0, 'unstarted opportunity should have no writer')
    const ended = await waitPlan(host, (st) => st.plan.state === 'not_entered',
      'unentered opportunity did not close', 6000)
    must(ended.activeChildren.length === 0, 'unentered opportunity should not leave a child')
    actual.second = ended.plan.state
    return actual
  })
})

// F9：宿主重开恢复；未决跨重启继续冻结；旧页面句柄失效。
await runScenario({
  id: 'F9',
  name: '宿主进程重开恢复预约，未决跨重启冻结，旧页面句柄失效',
  operation: 'A 正常关宿主后重开同一目录等待已存预约；B 杀写者留下未决后重开宿主；C 写者活跃时宿主崩溃后重开。',
  expected: '已排空档跨重启保留、到点可进入并核验；未决跨重启保留并阻断新预约；旧页面句柄均返回 page_expired。',
}, async () => {
  const actual = {}
  const app = hostAppPath()

  // A：正常关闭与重开，已排空档保留。
  {
    const root = makeTempRoot('fd-restartA-')
    let a = null, b = null
    try {
      a = await startHost({ root, hostApp: app })
      const opened = await a.admin('open', { options: {} })
      const handle = await attach(a)
      const s = await timeSet(a, handle, { baseVersion: 0, startOffset: 7000, duration: 5000 })
      must(s.res.ok === true, 'A schedule failed')
      const before = await a.admin('state')
      const slotRef = before.plan.slotId
      const version = before.plan.version
      const base = opened.base
      await a.stop()
      a = null
      b = await startHost({ root, hostApp: app })
      const reopened = await b.admin('open', { base })
      must(reopened.plan.state === 'scheduled' && reopened.plan.slotId === slotRef &&
        reopened.plan.version === version,
        'A: scheduled slot and plan version must survive graceful host restart: ' + J(reopened.plan))
      const oldHandle = await invoke(b, handle, 'time_read', {})
      must(oldHandle.ok === false && oldHandle.code === 'page_expired',
        'A: old page handle must expire in a new host process')
      const hb = await attach(b)
      await waitOffered(b, 16000)
      const create = await invoke(b, hb, 'workspace_create', {
        title: 'SYNTHETIC_F9_RESTART', text: '重开后写入', operationId: randomUUID(),
      })
      must(create.ok === true, 'A: write after restart failed: ' + J(create))
      const active = await b.admin('state')
      must(active.activeChildren.length === 1, 'A: new host must start a tracked writer')
      await b.admin('stopSlot', { slotRef: active.plan.slotId, reason: 'revoked' })
      await waitClosed(b)
      const verify = await b.admin('verify')
      must(verify.verdict === 'match', 'A: verify after restart failed: ' + J(verify))
      actual.A = {
        scheduledSlotSurvived: true, versionSurvived: true,
        oldPage: oldHandle.code, newWrite: create.ok, verify: verify.verdict,
      }
    } finally {
      try { await a?.stop() } catch {}
      try { await b?.stop() } catch {}
      removeRoot(root)
    }
  }

  // B：杀写者留下未决后关宿主再开，未决与旧 epoch 保留。
  {
    const root = makeTempRoot('fd-restartB-')
    let c = null, d = null
    try {
      c = await startHost({ root, hostApp: app })
      const opened = await c.admin('open', { options: { budget: { maxWallMs: 30000 } } })
      const handle = await attach(c)
      const s = await timeSet(c, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
      must(s.res.ok === true, 'B schedule failed')
      await waitOffered(c)
      const create = await invoke(c, handle, 'workspace_create', {
        title: 'SYNTHETIC_F9_FROZEN', text: '未决前的稿', operationId: randomUUID(),
      })
      must(create.ok === true, 'B create failed')
      const before = await c.admin('state')
      const base = opened.base
      const slotRef = before.plan.slotId
      const version = before.plan.version
      const epoch0 = (await c.admin('epoch')).epoch
      must(epoch0 && epoch0.length > 0, 'B epoch missing')
      await c.admin('killChild')
      await waitPlan(c, (st) => st.plan.state === 'unresolved' && st.scopeUnresolved, 'B not unresolved', 8000)
      await c.crash()
      c = null
      d = await startHost({ root, hostApp: app })
      const reopened = await d.admin('open', { base })
      must(reopened.plan.state === 'unresolved' && reopened.plan.reason === 'process_lost' &&
        reopened.scopeUnresolved === true && reopened.activeChildren.length === 0,
        'B: unresolved must survive host restart: ' + J(reopened.plan))
      must(reopened.plan.slotId === slotRef && reopened.plan.version === version,
        'B: plan state identity should be preserved')
      const epoch1 = await d.admin('epoch')
      must(epoch1.ok && epoch1.epoch === epoch0, 'B: old epoch must be preserved across restart')
      const oldHandle = await invoke(d, handle, 'time_read', {})
      must(oldHandle.ok === false && oldHandle.code === 'page_expired',
        'B: old page handle must expire after restart')
      const hd = await attach(d)
      const newSlot = await invoke(d, hd, 'time_set', {
        baseVersion: reopened.plan.version, startMs: now() + 1500, endMs: now() + 2500,
        operationId: randomUUID(),
      })
      must(newSlot.ok === false && newSlot.code === 'unresolved',
        'B: new reservation must stay blocked after restart: ' + J(newSlot))
      actual.B = {
        unresolvedSurvived: true, oldEpochPreserved: true, oldPage: oldHandle.code,
        newReservation: newSlot.code,
      }
    } finally {
      try { await c?.crash() } catch {}
      try { await d?.stop() } catch {}
      removeRoot(root)
    }
  }

  // C：写者活跃时宿主突然退出，重启后 scheduler 恢复为 unresolved。
  {
    const root = makeTempRoot('fd-restartC-')
    let e = null, f = null
    try {
      e = await startHost({ root, hostApp: app })
      const opened = await e.admin('open', { options: { budget: { maxWallMs: 30000 } } })
      const handle = await attach(e)
      const s = await timeSet(e, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
      must(s.res.ok === true, 'C schedule failed')
      await waitOffered(e)
      const create = await invoke(e, handle, 'workspace_create', {
        title: 'SYNTHETIC_F9_CRASH', text: '宿主崩溃时的稿', operationId: randomUUID(),
      })
      must(create.ok === true, 'C create failed')
      const before = await e.admin('state')
      const base = opened.base
      const childPid = before.writer?.pid
      const epochBefore = (await e.admin('epoch')).epoch
      must(childPid && before.activeChildren.length === 1, 'C writer missing')
      await e.crash()
      e = null
      const childGone = await waitPidGone(childPid, 6000)
      must(childGone === true, 'C: private child did not exit after host crash')
      f = await startHost({ root, hostApp: app })
      const reopened = await f.admin('open', { base })
      must(reopened.plan.state === 'unresolved' && reopened.plan.reason === 'process_lost' &&
        reopened.scopeUnresolved === true && reopened.activeChildren.length === 0,
        'C: host crash should recover as unresolved/process_lost: ' + J(reopened.plan))
      const oldHandle = await invoke(f, handle, 'time_read', {})
      must(oldHandle.ok === false && oldHandle.code === 'page_expired',
        'C: old page handle must expire after crash restart')
      const hf = await attach(f)
      const newSlot = await invoke(f, hf, 'time_set', {
        baseVersion: reopened.plan.version, startMs: now() + 1500, endMs: now() + 2500,
        operationId: randomUUID(),
      })
      must(newSlot.ok === false && newSlot.code === 'unresolved',
        'C: new reservation must stay blocked after crash restart: ' + J(newSlot))
      const epochAfter = (await f.admin('epoch')).epoch
      actual.C = {
        unresolvedAfterHostCrash: true, oldPage: oldHandle.code,
        newReservation: newSlot.code, privateChildExited: childGone,
        epochBefore: epochBefore ? 'present' : 'empty',
        epochAfter: epochAfter ? 'present' : 'empty',
      }
    } finally {
      try { await e?.stop() } catch {}
      try { await f?.stop() } catch {}
      removeRoot(root)
    }
  }
  return actual
})

// F10：只读核验在写者持锁时 indeterminate，平静时 match。
await runScenario({
  id: 'F10',
  name: '只读核验在写者持锁时为 indeterminate，平静时为 match',
  operation: '活跃写者持锁时调用受信只读核验；停止写者并等其退出后再调用同一核验。',
  expected: '前者 indeterminate 且原因含 writer_locked；后者 match、filesStable 与 treeStable 为真。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const actual = {}
    const handle = await attach(host)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'schedule failed')
    await waitOffered(host)
    const create = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F10', text: '核验用', operationId: randomUUID(),
    })
    must(create.ok === true, 'create failed')
    const during = await host.admin('verify')
    must(during.verdict === 'indeterminate' && (during.reasons ?? []).includes('writer_locked'),
      'active verify should be indeterminate: ' + J(during))
    const st = await host.admin('state')
    await host.admin('stopSlot', { slotRef: st.plan.slotId, reason: 'revoked' })
    await waitClosed(host)
    const after = await host.admin('verify')
    must(after.verdict === 'match' && after.filesStable === true && after.treeStable === true,
      'calm verify should match: ' + J(after))
    actual.during = { verdict: during.verdict, reasons: during.reasons }
    actual.after = { verdict: after.verdict, filesStable: after.filesStable, treeStable: after.treeStable }
    return actual
  })
})

// F11：合上/刷新不撤回未来空档、不产生隐藏预约或隐藏写入；明确撤回才取消。
await runScenario({
  id: 'F11',
  name: '合上或刷新不撤回未来空档，明确撤回才取消，无隐藏预约/写入',
  operation: '预约未来空档后关闭页面句柄；新句柄确认仍在；detach 模拟刷新；再明确 time_cancel；全程核对 slot 数、plan 版本与私有库作品数。',
  expected: '合上与 detach 后空档仍 scheduled、计划版本不变、作品为空；明确 time_cancel 后 state=cancelled 且版本递增；未产生额外预约或写入。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const actual = {}
    const h1 = await attach(host)
    const s = await timeSet(host, h1, { baseVersion: 0, startOffset: 3500, duration: 3000 })
    must(s.res.ok === true, 'schedule failed')
    const before = await host.admin('state')
    const version0 = before.plan.version
    await host.page('close', { handle: h1 })
    const afterClose = await host.admin('state')
    must(afterClose.plan.state === 'scheduled' && afterClose.plan.version === version0 &&
      afterClose.slots.length === 1 && afterClose.activeChildren.length === 0,
      'closing the page must not cancel or replace the future slot: ' + J(afterClose.plan))

    const h2 = await attach(host)
    const tr = await invoke(host, h2, 'time_read', {})
    must(tr.state === 'scheduled' && tr.version === version0, 'new page should see the future slot')
    await host.page('detach', { handle: h2 })
    const old = await invoke(host, h2, 'time_read', {})
    must(old.ok === false && old.code === 'page_expired', 'detached handle must be rejected')
    const afterDetach = await host.admin('state')
    must(afterDetach.plan.state === 'scheduled' && afterDetach.plan.version === version0 &&
      afterDetach.slots.length === 1, 'detach/refresh must not cancel or create slots')

    const h3 = await attach(host)
    const cancel = await invoke(host, h3, 'time_cancel', {
      baseVersion: version0, operationId: randomUUID(),
    })
    must(cancel.ok === true && cancel.state === 'cancelled' && cancel.version === version0 + 1,
      'explicit cancel should cancel the slot: ' + J(cancel))
    const afterCancel = await host.admin('state')
    must(afterCancel.slots.length === 1 && afterCancel.plan.state === 'cancelled',
      'explicit cancel must not create extra slots')
    const snap = await host.admin('snapshot')
    must(snap.ok === true && Object.keys(snap.state.items).length === 0 && snap.pending.length === 0,
      'close/refresh/cancel must not produce hidden writes')
    actual.afterClose = 'scheduled; unchanged version; 1 slot'
    actual.afterDetach = 'scheduled; unchanged version; 1 slot'
    actual.explicitCancel = cancel.state
    actual.hiddenWrites = 0
    return actual
  })
})

// F12：暂存后回执不明与关库异常进入未决；页面操作不能清除未决。
await runScenario({
  id: 'F12',
  name: '暂存后回执不明与关库异常进入未决，页面操作不能清除未决',
  operation: 'A 以 stage_only 故障写入（暂存但回执不明）；B 以 close_error 故障写入后停止写者；各自尝试页面新预约/取消并查未决、暂存恢复材料与私有库。',
  expected: 'A 返回 storage_error 后状态为 unresolved，暂存稿留在私有库，页面不能清除；B 关库失败进入 unresolved，页面操作同样不能解除。',
}, async () => {
  const actual = {}
  await withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    await host.admin('setNextWriterFault', { fault: 'stage_only' })
    const handle = await attach(host)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'A schedule failed')
    await waitOffered(host)
    const write = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F12_STAGE', text: '暂存后回执不明', operationId: randomUUID(),
    })
    must(write.ok === false && write.code === 'storage_error',
      'A stage_only should report unconfirmed: ' + J(write))
    const frozen = await waitPlan(host,
      (st) => st.plan.state === 'unresolved' && st.scopeUnresolved === true,
      'A did not become unresolved', 8000)
    must(frozen.activeChildren.length === 0, 'A child should have exited')
    const snapA = await host.admin('snapshot')
    must(snapA.ok === true && Object.keys(snapA.state.items).length === 0 && snapA.pending.length === 1,
      'A staged request should remain in private pending and not appear as a committed work: ' + J(snapA))
    actual.A = { write: write.code, state: frozen.plan.state, pending: snapA.pending.length }
    const cancelA = await invoke(host, handle, 'time_cancel', {
      baseVersion: frozen.plan.version, operationId: randomUUID(),
    })
    must(cancelA.ok === false && cancelA.code === 'unresolved', 'A page cancel must not clear unresolved')
    const newA = await invoke(host, handle, 'time_set', {
      baseVersion: frozen.plan.version, startMs: now() + 1500, endMs: now() + 2500,
      operationId: randomUUID(),
    })
    must(newA.ok === false && newA.code === 'unresolved', 'A page new reservation must be blocked')
    const stopA = await host.admin('stopSlot', { slotRef: frozen.plan.slotId, reason: 'revoked' })
    must(stopA.res?.result === 'unresolved', 'A stopSlot must not clear unresolved')
    const stillA = await host.admin('state')
    must(stillA.plan.state === 'unresolved' && stillA.scopeUnresolved,
      'A unresolved must remain after page/admin stop')
  })

  await withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    await host.admin('setNextWriterFault', { fault: 'close_error' })
    const handle = await attach(host)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'B schedule failed')
    await waitOffered(host)
    const write = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F12_CLOSE', text: '关库异常前写', operationId: randomUUID(),
    })
    must(write.ok === true, 'B create should succeed before close failure: ' + J(write))
    const st = await host.admin('state')
    await host.admin('stopSlot', { slotRef: st.plan.slotId, reason: 'revoked' })
    const frozen = await waitPlan(host,
      (st2) => st2.plan.state === 'unresolved' && st2.scopeUnresolved === true,
      'B close failure did not become unresolved', 8000)
    must(frozen.activeChildren.length === 0, 'B child should have exited')
    const cancelB = await invoke(host, handle, 'time_cancel', {
      baseVersion: frozen.plan.version, operationId: randomUUID(),
    })
    must(cancelB.ok === false && cancelB.code === 'unresolved', 'B page cancel must not clear unresolved')
    const newB = await invoke(host, handle, 'time_set', {
      baseVersion: frozen.plan.version, startMs: now() + 1500, endMs: now() + 2500,
      operationId: randomUUID(),
    })
    must(newB.ok === false && newB.code === 'unresolved', 'B page new reservation must be blocked')
    actual.B = { write: write.code, state: frozen.plan.state }
  })
  return actual
})

// F13（补充交错）：写结果迟到，受信侧不得把成功回给页面或重新打开机会。
await runScenario({
  id: 'F13',
  name: '迟到写回执不显示新成功、不重新打开机会，已经提交的事实由私有库核对',
  operation: '写者活跃时预置一次写结果延迟 1200ms；发起保存并确认写效果已记录后立即 stopSlot；等待迟到回执到达；检查页面响应、私有库版本、只读核验与旧号重试。',
  expected: '迟到回执不向页面返回成功而返回 storage_error；slot 保持停止后闭合且不重新打开；作品确已写入的第二稿由私有库和核验确认；已关闭机会重试同号返回 operation_conflict。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const handle = await attach(host)
    const s = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'schedule failed')
    await waitOffered(host)
    const create = await invoke(host, handle, 'workspace_create', {
      title: 'SYNTHETIC_F13', text: '第一稿', operationId: randomUUID(),
    })
    must(create.ok === true, 'create failed')
    const read = await invoke(host, handle, 'workspace_read', { itemId: create.itemId })
    must(read.ok === true && read.version === 1, 'read v1 failed')
    const before = await host.admin('state')
    const slotRef = before.plan.slotId
    const beforeCount = before.writer.operationCount
    const delay = await host.admin('delayNextWrite', { ms: 1200 })
    must(delay.ok === true, 'delay fault not armed')
    const token = randomUUID()
    const saveArgs = {
      itemId: create.itemId, baseRevision: 1, baseVersion: 1, text: '迟到的第二稿', operationId: token,
    }
    const savePromise = invoke(host, handle, 'workspace_save', saveArgs)
    await waitFor(async () => {
      const x = await host.admin('state')
      return x.writer && x.writer.operationCount > beforeCount ? x : null
    }, { timeoutMs: 3000, intervalMs: 10, message: 'late write effect was not observed' })
    const stop = await host.admin('stopSlot', { slotRef, reason: 'revoked' })
    must(stop.res?.result === 'accepted', 'stop during delayed result failed: ' + J(stop))
    const late = await savePromise
    must(late.ok === false && late.code === 'storage_error',
      'late writer result must not be shown as success: ' + J(late))
    await waitClosed(host)
    const snap = await host.admin('snapshot')
    const item = snap.state.items[create.itemId]
    must(snap.ok === true && item && item.versions.length === 2 &&
      item.versions.at(-1).text === '迟到的第二稿',
    'the write committed before revocation should be in the private vault')
    const verify = await host.admin('verify')
    must(verify.verdict === 'match' && verify.counts.confirmed === 2,
      'verify should confirm create and the late-committed save: ' + J(verify))
    const retry = await invoke(host, handle, 'workspace_save', saveArgs)
    must(retry.ok === false && retry.code === 'operation_conflict',
      'closed opportunity must not accept the old operation id: ' + J(retry))
    const final = await host.admin('state')
    must(final.plan.state === 'closed' && final.activeChildren.length === 0,
      'late result must not reopen the opportunity')
    return {
      lateResult: late.code, privateVaultSecondVersion: true,
      verify: verify.verdict, retryAfterClosed: retry.code, finalState: final.plan.state,
    }
  })
})

// F14（补充交错）：旧页面在途回复不能作为成功交付，也不能覆盖新页面看到的状态。
await runScenario({
  id: 'F14',
  name: '旧页面在途回复不交付成功，新页面看到受信侧已提交的状态',
  operation: '写者活跃时延迟一次保存结果；在结果回来前移除旧页面句柄；等待旧请求返回；新页面句柄再读同一作品；停止后核对版本与核验。',
  expected: '旧页面句柄收到 page_expired 而不是保存成功；受信侧已提交的正文供新页面重新读取，不把旧回复当成新页面状态；核验 match。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host }) => {
    const h1 = await attach(host)
    const s = await timeSet(host, h1, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s.res.ok === true, 'schedule failed')
    await waitOffered(host)
    const create = await invoke(host, h1, 'workspace_create', {
      title: 'SYNTHETIC_F14', text: '第一稿', operationId: randomUUID(),
    })
    must(create.ok === true, 'create failed')
    const read = await invoke(host, h1, 'workspace_read', { itemId: create.itemId })
    must(read.ok === true && read.version === 1, 'read v1 failed')
    const before = await host.admin('state')
    const beforeCount = before.writer.operationCount
    const delay = await host.admin('delayNextWrite', { ms: 1200 })
    must(delay.ok === true, 'delay fault not armed')
    const savePromise = invoke(host, h1, 'workspace_save', {
      itemId: create.itemId, baseRevision: 1, baseVersion: 1,
      text: '新页面必须读到的第二稿', operationId: randomUUID(),
    })
    await waitFor(async () => {
      const x = await host.admin('state')
      return x.writer && x.writer.operationCount > beforeCount ? x : null
    }, { timeoutMs: 3000, intervalMs: 10, message: 'old-page write effect not observed' })
    await host.page('detach', { handle: h1 })
    const oldReply = await savePromise
    must(oldReply.ok === false && oldReply.code === 'page_expired',
      'old page in-flight reply must be rejected, not delivered as success: ' + J(oldReply))
    const h2 = await attach(host)
    const fresh = await invoke(host, h2, 'workspace_read', { itemId: create.itemId })
    must(fresh.ok === true && fresh.text === '新页面必须读到的第二稿',
      'new page should read the committed state from the trusted host: ' + J(fresh))
    const st = await host.admin('state')
    await host.admin('stopSlot', { slotRef: st.plan.slotId, reason: 'revoked' })
    await waitClosed(host)
    const verify = await host.admin('verify')
    must(verify.verdict === 'match' && verify.counts.confirmed === 2,
      'old-page delivery gate should not alter the committed state: ' + J(verify))
    return {
      oldPageReply: oldReply.code, newPageRead: 'committed second draft',
      verify: verify.verdict, confirmed: verify.counts.confirmed,
    }
  })
})

// P1：隐私方向扫描。页面/普通通道不得出现钥匙与私有正文；写入路径的私有回传不含
// 正文或钥匙。受信父进程到子进程的下行会带必要正文/钥匙，方向在交接说明中单列。
await runScenario({
  id: 'P1',
  name: '隐私：页面响应、普通通道、事件、进程参数与私有回传的方向扫描',
  operation: '两段写入式页面流程（仅 create，不读正文）；以独立金丝雀扫描 page 响应、普通会话/日志/索引/用量、插件事件、子进程参数、子进程回传和宿主 stdout/stderr；第二段之前已有一件带旧正文的作品。',
  expected: '页面响应、普通通道与子进程回传不含钥匙或正文/旧正文；普通通道稳定且仍有合成普通会话；旧正文只留在受信宿主内存的核验前态中。',
}, async () => {
  return withFixture({ budget: { maxWallMs: 30000 } }, async ({ host, opened }) => {
    const actual = {}
    const c = canaries()
    const key = readFixtureKey(opened.base)
    must(typeof key === 'string' && key.length > 0, 'fixture key unavailable')
    const markers = markersFrom({ key, canaries: c })
    const handle = await attach(host)
    const baselineState = await host.admin('state')
    const channelDir = baselineState.channelDir
    const channelBefore = snapshotTree(channelDir)
    const busBefore = J(baselineState.busEvents)
    must(filesUnder(channelDir).length > 0, 'ordinary channel baseline missing')

    const s1 = await timeSet(host, handle, { baseVersion: 0, startOffset: 800, duration: 30000 })
    must(s1.res.ok === true, 'P1 schedule1 failed')
    await waitOffered(host)
    const r1 = await invoke(host, handle, 'workspace_create', {
      title: c.titleA, text: c.bodyA, operationId: randomUUID(),
    })
    must(r1.ok === true, 'P1 create A failed')
    must(scanText(J(r1), markers).length === 0, 'page create response leaked markers')
    const child1 = await host.admin('childMessages')
    must(scanText(J(child1), markers).length === 0, 'private return for create leaked markers')
    const st1 = await host.admin('state')
    must(scanText(J(st1), markers).length === 0, 'trusted admin state leaked markers')
    must(scanText(J(child1.spawnargs), markers).length === 0, 'child spawnargs leaked markers')

    const stop1 = await host.admin('stopSlot', { slotRef: st1.plan.slotId, reason: 'revoked' })
    must(stop1.res?.result === 'accepted', 'P1 stop1 failed')
    await waitClosed(host)
    const channels1 = scanFiles(channelDir, markers)
    must(channels1.length === 0, 'ordinary channels leaked markers after first flow: ' + J(channels1))
    const bus1 = J((await host.admin('state')).busEvents)
    must(bus1 === busBefore, 'plugin bus events changed during first flow')

    const after1 = await host.admin('state')
    const s2 = await timeSet(host, handle, {
      baseVersion: after1.plan.version, startOffset: 800, duration: 30000,
    })
    must(s2.res.ok === true, 'P1 schedule2 failed')
    await waitOffered(host)
    const r2 = await invoke(host, handle, 'workspace_create', {
      title: c.titleB, text: c.bodyB, operationId: randomUUID(),
    })
    must(r2.ok === true, 'P1 create B failed')
    must(scanText(J(r2), markers).length === 0, 'page second create response leaked markers')
    const child2 = await host.admin('childMessages')
    must(scanText(J(child2), markers).length === 0,
      'second private return leaked new or recovery-prior markers')
    const st2 = await host.admin('state')
    must(scanText(J(st2), markers).length === 0, 'trusted admin state leaked markers after second flow')
    const stop2 = await host.admin('stopSlot', { slotRef: st2.plan.slotId, reason: 'revoked' })
    must(stop2.res?.result === 'accepted', 'P1 stop2 failed')
    await waitClosed(host)

    const channelAfter = snapshotTree(channelDir)
    must(J(channelAfter) === J(channelBefore), 'ordinary channel files changed during write-only flows')
    const channelsFinal = scanFiles(channelDir, markers)
    must(channelsFinal.length === 0, 'ordinary channels leaked markers after second flow: ' + J(channelsFinal))
    const bus2 = J((await host.admin('state')).busEvents)
    must(bus2 === busBefore, 'plugin bus events changed during second flow')
    const stdoutHits = scanText(host.stdout + host.stderr, markers)
    must(stdoutHits.length === 0, 'host stdout/stderr leaked markers: ' + J(stdoutHits))
    const ordinaryHasVisible = scanFiles(channelDir, { ordinary: 'SYNTHETIC_FRONT_ORDINARY_VISIBLE_7c31' }).length > 0
    must(ordinaryHasVisible, 'ordinary channel scan is not meaningful (synthetic ordinary marker missing)')
    actual.privateMarkers = '0 hits in page responses, admin state, ordinary channels, bus events, child messages, spawnargs, stdout/stderr'
    actual.ordinaryChannelFiles = filesUnder(channelDir).length
    actual.ordinaryChannelFilesStable = true
    actual.ordinaryVisibleMarkerPresent = true
    actual.recoveryPriorCanary = 'present only in private vault / trusted before-state, absent from second writer return'
    actual.directionNote = 'trusted parent -> private child carries necessary user content and keys; page -> trusted adapter carries submitted content only'
    return actual
  })
})

const failuresCount = failures.length
console.log('RESULT_JSON ' + J({
  suite: 'verify.mjs', startedAt, node: process.version, hostApp: hostAppPath(),
  passed: results.filter((r) => r.result === 'PASS').length,
  failed: failuresCount, checks: results,
}))
process.exitCode = failuresCount ? 1 : 0
