// 阶段 A 施工：私有回合子进程（A-adapter 的 privateLease 只在进程内创建）。
// 只接收受信控制面给的配置、合成脚本与证据区路径；不接真实模型，不落内容。
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { vault } from './core/vault.mjs'
import { privateDesk } from './desk.mjs'
import { acquire } from './lease.mjs'
import { createGateway } from './gateway.mjs'
import { entryA, introA, toolsA } from './entry-a.mjs'
import { parseSynthetic } from './synthetic.mjs'
import { createEvidence } from './evidence.mjs'
import { createExecutionGuard } from './execution-guard.mjs'
import { digestJSON, sha256 } from './contracts.mjs'

const firstRequest = JSON.stringify({
  system: introA,
  tools: toolsA,
  messages: [{ role: 'user', content: '这里是一段空白的时间。' }],
})
const FIRST_SCREEN_DIGEST = sha256(firstRequest)
const TOOL_ORDER_DIGEST = digestJSON(toolsA.map((t) => t.name))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.once('message', (msg) => { run(msg).catch((e) => finishWith({ finish: 'error', error: String((e && e.message) || e) })) })
}

let sendEnd
function sendToParent(m, cb) { try { if (process.connected) process.send(m, cb || (() => {})) } catch {} }
function finishWith(out) {
  sendToParent({ type: 'end', firstScreenDigest: FIRST_SCREEN_DIGEST, toolOrderDigest: TOOL_ORDER_DIGEST, leaseSerializable: false, ...out },
    () => { try { process.disconnect() } catch {}; process.exit(0) })
}

let letters = 0
let stopped = false
let waitResolve = null
let pendingWait = null
process.on('message', (m) => {
  if (!m || typeof m !== 'object') return
  if (m.type === 'letter') letters += 1
  if (m.type === 'stop') stopped = true
  if (m.type === 'continue' || m.type === 'letter' || m.type === 'stop') {
    if (waitResolve) { const r = waitResolve; waitResolve = null; r() }
  }
})
function waitForControl() {
  return new Promise((resolve) => { waitResolve = resolve; sendToParent({ type: 'waiting' }) })
}

async function run(config) {
  const cfg = { ...config.cfg, key: Buffer.from(config.cfg.keyBase64, 'base64') }
  const seed = config.seed
  const executionGuard = await createExecutionGuard(config)
  const expectedGrant = { scope: cfg.scope, slotId: seed.slotId, runId: seed.runId }
  const now = () => Date.now() + (config.clockOffset ?? 0)
  const evidence = createEvidence(config.evidenceFile)
  const batchKey = Buffer.from(config.batchKeyBase64, 'base64')
  const lease = Object.freeze({
    slotId: seed.slotId, generation: seed.generation, runId: seed.runId, scope: seed.scope,
    deadline: seed.deadline, route: seed.route, nonce: randomUUID(),
  })
  const leaseSet = new WeakSet()
  leaseSet.add(lease)
  if (lease.scope !== cfg.scope) return finishWith({ finish: 'lease_mismatch' })
  if (lease.route?.kind !== 'synthetic') return finishWith({ finish: 'route_unsupported' })
  if (now() >= lease.deadline) return finishWith({ finish: 'lease_expired' })

  let lock = null
  let v = null
  let port = null
  let gateway = null
  let opened = false
  let blockedAtOpen = false
  let openedAt = null
  const effects = []
  const wire = []
  let modelCalls = 0
  let actionCount = 0
  const budget = config.grant?.budget ?? {}
  const maxRounds = Number.isSafeInteger(budget.maxRounds) ? budget.maxRounds : 8
  const maxActions = Number.isSafeInteger(budget.maxActions) ? budget.maxActions : 8
  let closeError = null
  const closed = () => {
    gateway?.clearCreds()
    try { port?.revoke?.() } catch {}
    try { if (opened) v?.switchAccess(false) } catch (error) { closeError = String(error?.message ?? error) }
    try { lock?.release?.() } catch (error) { closeError ??= String(error?.message ?? error) }
    try { evidence.close() } catch (error) { closeError ??= String(error?.message ?? error) }
    try { executionGuard.close() } catch {}
  }
  const finish = (code, extra = {}) => ({ finish: code, ...extra })
  let outcome = 'noop'
  let finishCode = 'closed'
  let deadlineReached = false
  const deadlineTimer = setTimeout(() => {
    deadlineReached = true
    stopped = true
    if (waitResolve) { const resolve = waitResolve; waitResolve = null; resolve() }
  }, Math.max(0, lease.deadline - now()))
  try {
    async function openWorkspace() {
      if (opened) return
      lock = acquire(cfg.control)
      v = vault({
        ...cfg,
        fault: (phase) => {
          if (config.fault === 'close_error' && phase === 'close:before') throw Error('synthetic close failure')
        },
      })
      const epoch = v.switchAccess(true)
      opened = true
      const token = Object.freeze({})
      const desk = privateDesk({
        ...cfg, epoch,
        authorize: (t) => t === token,
        onStaged: config.fault === 'stage_only' ? async () => false : async () => true,
      })
      port = desk.opportunity(token)
      openedAt = now()
      let pendingIds = []
      try {
        const st = await port.staged()
        if (st && st.ok && Array.isArray(st.ids)) pendingIds = st.ids
      } catch {}
      if (pendingIds.length) blockedAtOpen = true
      gateway = createGateway({
        desk: port, evidence, batchKey, blocked: blockedAtOpen,
        onEffect: (effect) => { effects.push(effect); sendToParent({ type: 'effect', ...effect }) },
      })
      sendToParent({ type: 'opened', pending: pendingIds.length > 0 })
    }
    for (let i = 0; i < config.script.length; i++) {
      if (deadlineReached || now() >= lease.deadline) { finishCode = 'deadline'; outcome = 'turn_failed'; break }
      if (stopped) { finishCode = 'stopped'; outcome = 'turn_failed'; break }
      if (!executionGuard.check(expectedGrant)) { finishCode = 'stopped'; outcome = 'turn_failed'; break }
      const item = config.script[i]
      const parsed = parseSynthetic(item)
      if (parsed.kind === 'wait') {
        await waitForControl()
        if (deadlineReached || now() >= lease.deadline) { finishCode = 'deadline'; outcome = 'turn_failed'; break }
        if (stopped) { finishCode = 'stopped'; outcome = 'turn_failed'; break }
        continue
      }
      if (modelCalls >= maxRounds) { finishCode = 'budget_exceeded'; outcome = 'turn_failed'; break }
      // 下一份模型请求是否真的发出：SEND_FAIL 不发，因此上一条读结果不算交付。
      if (parsed.kind === 'send_fail') { wire.push('send_fail'); finishCode = 'send_failed'; outcome = 'turn_failed'; break }
      // 除 SEND_FAIL/WAIT 外，请求已发出：上一份工具结果（尤其读结果）此刻才算送入后续模型请求。
      if (modelCalls > 0 && gateway) gateway.deliver()
      modelCalls += 1
      if (parsed.kind === 'empty_end') { wire.push('empty_end'); finishCode = 'ended'; outcome = 'noop'; break }
      if (parsed.kind === 'noop') { wire.push('explicit_noop'); finishCode = 'ended'; outcome = 'noop'; break }
      if (parsed.kind === 'timeout') { wire.push('timeout'); finishCode = 'timeout'; outcome = 'turn_failed'; break }
      if (parsed.kind === 'truncated') { wire.push('truncated'); finishCode = 'truncated'; outcome = 'turn_failed'; break }
      if (parsed.kind === 'no_response') { wire.push('no_response'); finishCode = 'no_response'; outcome = 'turn_failed'; break }
      if (parsed.kind === 'free_text') { wire.push('free_text'); finishCode = 'unhandled_text'; outcome = 'unhandled_text'; break }
      if (parsed.kind === 'invalid') { wire.push('invalid'); finishCode = 'invalid_output'; outcome = 'turn_failed'; break }
      if (parsed.kind !== 'call') { wire.push('invalid'); finishCode = 'invalid_output'; outcome = 'turn_failed'; break }

      if (actionCount >= maxActions) { finishCode = 'budget_exceeded'; outcome = 'turn_failed'; break }
      if (!opened) {
        const openResult = await executionGuard.run(expectedGrant, async () => {
          await openWorkspace()
          return { ok: true }
        })
        if (!openResult.ok) { finishCode = 'stopped'; outcome = 'turn_failed'; break }
      }
      let result
      if (blockedAtOpen) {
        result = { ok: false, code: 'unresolved' }
        const effect = {
          id: parsed.id, action: parsed.action, ok: false, code: 'unresolved',
          handle: null, itemId: null, operationId: null, revision: null, version: null,
          status: null, unchanged: null, baseVersion: null, baseRevision: null,
          explicit: null, listCount: null,
        }
        effects.push(effect)
        sendToParent({ type: 'effect', ...effect })
      } else {
        result = await executionGuard.run(expectedGrant, () => gateway.act(parsed.id, parsed.action, parsed.args))
      }
      actionCount += 1
      wire.push({ id: parsed.id, action: parsed.action, ok: result.ok === true, code: result.ok ? null : result.code })
      if (result.code === 'unresolved' && blockedAtOpen) { finishCode = 'unresolved_blocked'; outcome = 'unresolved_blocked'; break }
      if (result.code === 'commit_unknown' || result.code === 'storage_error') { finishCode = 'unresolved'; outcome = 'commit_unknown'; break }
      if (deadlineReached || now() >= lease.deadline) { finishCode = 'deadline'; outcome = 'turn_failed'; break }
      if (stopped) { finishCode = 'stopped'; outcome = 'turn_failed'; break }
    }
    if (finishCode === 'closed') {
      // 脚本耗尽但没有终止决定：按无响应报告，不补写、不重抽。
      finishCode = 'no_response'
      outcome = 'turn_failed'
    }
  } catch (e) {
    finishCode = 'error'
    outcome = 'turn_failed'
    sendToParent({ type: 'error', message: String((e && e.message) || e).slice(0, 200) })
  } finally {
    clearTimeout(deadlineTimer)
    closed()
    if (closeError) { finishCode = 'unresolved'; outcome = 'commit_unknown' }
  }
  finishWith({
    finish: finishCode, outcome, wire, effects, modelCalls, actionCount,
    opened, openedAt, blockedAtOpen, letters, stopped, leaseCreated: true, closeError,
  })
}
