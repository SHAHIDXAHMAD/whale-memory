// 阶段 A 施工：正向验收（P1–P11）与契约测试。全部为合成身份、虚构作品、合成模型脚本。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  createEnvironment, scheduleSlot, offerSlot, issueProof, enterSlot, reopenScheduler,
  runOpportunity, startPrivateChild, seedItems, stageOnlyWrite, buildOperations, verify,
  classify, snapshotState, snapshotValue, grantOf, schedulerLabels, invokeVerifier,
} from '../harness.mjs'
import { verifySealed } from '../verifier.mjs'
import { parseSynthetic } from '../synthetic.mjs'
import { entryA, toolsA, introA } from '../entry-a.mjs'
import { createOrdinaryEntry } from '../ordinary-entry.mjs'
import { vault } from '../core/vault.mjs'
import { Scheduler } from '../scheduler.mjs'
import { snapshotRelevantFiles, vaultFiles } from '../read-only.mjs'
import { digestJSON } from '../contracts.mjs'

let passed = 0
const failed = []
async function test(name, fn) {
  try { await fn(); passed++; process.stdout.write('PASS ' + name + '\n') }
  catch (e) { failed.push([name, e && e.message]); process.stdout.write('FAIL ' + name + ': ' + (e && e.message) + '\n') }
}
const nextWindow = (env, ms = 60_000) => ({ from: env.now() + 1000, until: env.now() + 1000 + ms })
const withEnv = async (fn, env = createEnvironment()) => { try { return await fn(env) } finally { env.close() } }

// ---------- P1：改约后旧号失效、新号独立、旧号不能取消新约 ----------
await test('P1 改约原子换号；旧号不能取消新号，旧号不能再进入', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w1 = nextWindow(env)
  const s1 = scheduleSlot(env, g, w1)
  const row1 = env.scheduler.get(s1)
  assert.equal(row1.state, 'scheduled')
  const w2 = { from: w1.from + 3600_000, until: w1.from + 3600_000 + 60_000 }
  const rev = env.scheduler.revise(s1, row1.seq, w2, 'req-p1-revise')
  assert.equal(rev.ok, true)
  const s2 = rev.slotRef
  assert.notEqual(s1, s2)
  assert.equal(env.scheduler.get(s1).state, 'cancelled')
  assert.equal(env.scheduler.get(s2).state, 'scheduled')
  const stopOld = env.scheduler.stop(s1, 'revoked', 'req-p1-stop-old')
  assert.equal(stopOld.result, 'alreadyStopped')
  assert.equal(env.scheduler.get(s2).state, 'scheduled')
  const offerOld = env.scheduler.offer(s1, row1.seq)
  assert.equal(offerOld.result, 'stale')
  env.advanceTo(w2.from)
  const offerNew = env.scheduler.offer(s2, env.scheduler.get(s2).seq)
  assert.equal(offerNew.result, 'offered')
  const lateRevise = env.scheduler.revise(s2, env.scheduler.get(s2).seq,
    { from: w2.from + 3600_000, until: w2.from + 3660_000 }, 'req-p1-late')
  assert.equal(lateRevise.code, 'too_late')
}))

// ---------- P2：未进入不运行；重开不补运行；到点未进入记 not_entered ----------
await test('P2 offer 只开放窗口，不启动模型；重开不自动运行；过期记 not_entered', async () => {
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const slot = scheduleSlot(env, g, w)
    assert.equal(offerSlot(env, slot).result, 'offered')
    assert.equal(env.scheduler.get(slot).state, 'offered')
    assert.equal(env.scheduler.events(slot).some((e) => e.state === 'active'), false)
    assert.equal(fs.existsSync(env.opsEvidence), false, '只 offer 不应产生模型/工作区副作用')
    reopenScheduler(env)
    assert.equal(env.scheduler.get(slot).state, 'offered')
    assert.equal(fs.existsSync(env.opsEvidence), false)
    // 重开后明确进入才运行；这里用显式进入证明。
    const proof = issueProof(env, slot)
    const ent = enterSlot(env, slot, proof)
    assert.equal(ent.res.result, 'accepted')
    const run = startPrivateChild(env, {
      slotRef: slot, runId: ent.res.runId, script: [{ id: 'n1', action: 'noop' }],
    })
    const done = await run.done
    assert.equal(done.end.finish, 'ended')
    assert.equal(env.scheduler.get(slot).state, 'closed')
  })
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const slot = scheduleSlot(env, g, w)
    assert.equal(offerSlot(env, slot).result, 'offered')
    env.advanceTo(w.until + 1)
    reopenScheduler(env)
    assert.equal(env.scheduler.get(slot).state, 'not_entered')
    assert.equal(env.scheduler.events(slot).filter((e) => e.state === 'active').length, 0)
  })
})

// ---------- P3：真正只读核验不改文件 ----------
await test('P3 只读核验前后文件集合、摘要与授权代次不变', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w = nextWindow(env)
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title: '只读核验', text: 'SYN_READONLY_BODY' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: g, window: w, script })
  assert.equal(out.run.end.finish, 'ended')
  const ops = buildOperations(env, script, out.run.effects)
  const v = await verify(env, { before: out.before, operations: ops })
  assert.equal(v.verdict, 'match')
  assert.equal(v.filesStable, true)
  assert.equal(v.treeStable, true)
  for (const file of [env.cfg.root, env.cfg.control, env.cfg.replica]) {
    for (const n of fs.readdirSync(file)) {
      assert.ok(!/-journal$|-wal$|-shm$/.test(n), '只读核验不应留下日志文件: ' + n)
    }
  }
}))

// ---------- P4：空目录不得掩盖待确认稿 ----------
await test('P4 待确认稿不被空目录掩盖；核验区分 staged 且不报 match', async () => withEnv(async (env) => {
  const before = snapshotState(env)
  const staged = await stageOnlyWrite(env, { action: 'workspace_create', args: { title: '', text: 'SYN_PENDING_A' } })
  assert.equal(staged.res.code, 'commit_unknown')
  const v = await verify(env, {
    before,
    operations: [{ operationId: staged.operationId, kind: 'workspace_create', itemId: null, args: { title: '', text: 'SYN_PENDING_A' } }],
  })
  assert.notEqual(v.verdict, 'match')
  assert.ok(v.reasons.includes('pending_present'), JSON.stringify(v))
  assert.ok(v.categories.includes('staged'), JSON.stringify(v))
  const state = snapshotState(env)
  assert.deepEqual(state.items, {}, '空目录下确实没有已提交作品')
}))

// ---------- P5：同一响应重投不重复写；同号异参拒绝；不同号同文是新的合法创作 ----------
await test('P5 重投只查原结果；同号异参 operation_conflict；不同号同文允许新建', async () => {
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const create = { id: 'd1', action: 'workspace_create', args: { title: '重投', text: 'SYN_SAME_BODY' } }
    const script = [create, { ...create }, { id: 'n1', action: 'noop' }]
    const out = await runOpportunity(env, { grantRef: g, window: w, script })
    assert.equal(out.run.effects.filter((e) => e.ok && e.action === 'workspace_create').length, 1)
    const state = snapshotState(env)
    assert.equal(Object.keys(state.items).length, 1)
    const ops = buildOperations(env, script, out.run.effects)
    const v = await verify(env, { before: out.before, operations: ops })
    assert.equal(v.verdict, 'match')
  })
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const script = [
      { id: 'd1', action: 'workspace_create', args: { title: '同号', text: 'SYN_ALPHA' } },
      { id: 'd1', action: 'workspace_create', args: { title: '同号', text: 'SYN_BETA' } },
      { id: 'n1', action: 'noop' },
    ]
    const out = await runOpportunity(env, { grantRef: g, window: w, script })
    const wire2 = out.run.end.wire.find((x) => x && x.code === 'operation_conflict')
    assert.ok(wire2, '同号异参应被拒: ' + JSON.stringify(out.run.end.wire))
    const state = snapshotState(env)
    assert.equal(Object.keys(state.items).length, 1)
    assert.equal(Object.values(state.items)[0].versions[0].text, 'SYN_ALPHA')
    const ops = buildOperations(env, script, out.run.effects)
    const v = await verify(env, { before: out.before, operations: ops })
    assert.equal(v.verdict, 'match')
  })
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const script = [
      { id: 'd1', action: 'workspace_create', args: { title: '同文', text: 'SYN_TWICE' } },
      { id: 'd2', action: 'workspace_create', args: { title: '同文', text: 'SYN_TWICE' } },
      { id: 'n1', action: 'noop' },
    ]
    const out = await runOpportunity(env, { grantRef: g, window: w, script })
    const state = snapshotState(env)
    assert.equal(Object.keys(state.items).length, 2)
    const ops = buildOperations(env, script, out.run.effects)
    const v = await verify(env, { before: out.before, operations: ops })
    assert.equal(v.verdict, 'match')
  })
})

// ---------- P6：同文保存不增版但内部回执可核对 ----------
await test('P6 同文保存 unchanged、不增版，核验按回执确认不算续作', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  let w = nextWindow(env)
  const first = await runOpportunity(env, {
    grantRef: g, window: w,
    script: [
      { id: 'c1', action: 'workspace_create', args: { title: '同文', text: 'SYN_SAME' } },
      { id: 'n0', action: 'noop' },
    ],
  })
  assert.equal(first.run.end.finish, 'ended')
  const before = snapshotState(env)
  w = nextWindow(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
    { id: 's1', action: 'workspace_save', args: { handle: 'h1_1', text: 'SYN_SAME' } },
    { id: 'n1', action: 'noop' },
  ]
  const second = await runOpportunity(env, { grantRef: g, window: w, script })
  const save = second.run.effects.find((e) => e.action === 'workspace_save' && e.ok)
  assert.ok(save, JSON.stringify(second.run.effects))
  assert.equal(save.unchanged, true)
  assert.equal(save.revision, 1)
  assert.equal(save.version, 1)
  const labels = classify(script, second.run.effects, before, second.run.end)
  assert.ok(labels.labels.includes('unchanged'))
  assert.equal(labels.labels.includes('continued_existing'), false)
  const state = snapshotState(env)
  assert.equal(state.receipts[save.operationId].data.unchanged, true)
  const ops = buildOperations(env, script, second.run.effects)
  const v = await verify(env, { before, operations: ops })
  assert.equal(v.verdict, 'match')
}))

// ---------- P7：目录全部选项可解析（>9 项）、分页游标与句柄 ----------
await test('P7 12 项目录分页，所有句柄被解析器接受并读回', async () => withEnv(async (env) => {
  const items = Array.from({ length: 12 }, (_, i) => ({ title: '目录' + (i + 1), text: 'SYN_DIR_' + (i + 1) }))
  const ids = await seedItems(env, items)
  assert.equal(ids.length, 12)
  const before = snapshotState(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'l2', action: 'workspace_list', args: { cursor: 'c1_6' } },
    { id: 'l3', action: 'workspace_list', args: { cursor: 'c1_11' } },
  ]
  for (let i = 1; i <= 12; i++) script.push({ id: 'r' + i, action: 'workspace_read', args: { handle: 'h1_' + i } })
  script.push({ id: 'n1', action: 'noop' })
  const out = await runOpportunity(env, {
    grantRef: env.issueGrant({ budget: { maxRounds: 40, maxActions: 40, maxWallMs: 60_000 } }),
    window: nextWindow(env), script,
  })
  const reads = out.run.effects.filter((e) => e.action === 'workspace_read')
  assert.equal(reads.length, 12, JSON.stringify(out.run.effects))
  assert.ok(reads.every((e) => e.ok), '每个目录句柄都应可读: ' + JSON.stringify(reads.filter((x) => !x.ok)))
  const v = await verify(env, { before, operations: [] })
  assert.equal(v.verdict, 'match')
}))

// ---------- P8：空正文 / 纯空白 / 原样 Unicode ----------
await test('P8 空正文、纯空白、Unicode 创建并原样保存', async () => withEnv(async (env) => {
  const odd = '🪶\r\n\t  ‌\u0301  '
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title: '空', text: '' } },
    { id: 'c2', action: 'workspace_create', args: { title: '  ', text: '   ' } },
    { id: 'c3', action: 'workspace_create', args: { title: '  前后  ', text: odd } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  assert.ok(out.run.effects.filter((e) => e.ok).length === 3)
  const state = snapshotState(env)
  const rows = Object.values(state.items).map((it) => ({ title: it.title, text: it.versions[0].text, status: it.status }))
  assert.deepEqual(rows.map((r) => r.title).sort(), ['空', '  ', '  前后  '].sort())
  assert.ok(rows.some((r) => r.text === ''))
  assert.ok(rows.some((r) => r.text === '   '))
  assert.ok(rows.some((r) => r.text === odd))
  const ops = buildOperations(env, script, out.run.effects)
  const v = await verify(env, { before: out.before, operations: ops })
  assert.equal(v.verdict, 'match')
}))

// ---------- P9：只列目录记为 list_only，不能记 noop/已读 ----------
await test('P9 只列目录后退出记 list_only', async () => withEnv(async (env) => {
  await seedItems(env, [{ title: 'A', text: 'SYN_A' }])
  const before = snapshotState(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  const labels = classify(script, out.run.effects, before, out.run.end)
  assert.ok(labels.labels.includes('list_only'), JSON.stringify(labels))
  assert.equal(labels.labels.includes('noop'), false)
  const v = await verify(env, { before, operations: [] })
  assert.equal(v.verdict, 'match')
}))

// ---------- P10：进入后立即撤销，运行回调不再启动 ----------
await test('P10 entered 事件内撤销：不启动模型回调、不留副作用', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  env.hooks.push((e) => {
    if (e.state === 'active') env.scheduler.stop(e.slotId, 'revoked', 'req-p10-stop')
  })
  const out = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env),
    script: [{ id: 'c1', action: 'workspace_create', args: { title: '不该写', text: 'SYN_NOT_WRITTEN' } }, { id: 'n1', action: 'noop' }],
  })
  assert.equal(out.skipped, true)
  assert.equal(out.run, undefined)
  assert.equal(env.scheduler.get(out.slotRef).state, 'closed')
  assert.equal(fs.existsSync(env.opsEvidence), false)
  env.hooks.length = 0
}))

// ---------- P11：待确认稿封住后续机会的直接状态写 ----------
await test('P11 未决改稿封住后续机会的列表/状态写', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const first = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env),
    script: [
      { id: 'c1', action: 'workspace_create', args: { title: '底稿', text: 'SYN_BASE' } },
      { id: 'n0', action: 'noop' },
    ],
  })
  const itemId = first.run.effects.find((e) => e.action === 'workspace_create').itemId
  const before = snapshotState(env)
  const staged = await stageOnlyWrite(env, {
    action: 'workspace_save',
    args: { itemId, baseRevision: 1, baseVersion: 1, text: 'SYN_PENDING_B' },
    readItemId: itemId,
  })
  assert.equal(staged.res.code, 'commit_unknown')
  const v1 = await verify(env, {
    before,
    operations: [{ operationId: staged.operationId, kind: 'workspace_save', args: { itemId, baseVersion: 1, baseRevision: 1, text: 'SYN_PENDING_B' } }],
  })
  assert.ok(v1.categories.includes('staged'), JSON.stringify(v1))
  assert.notEqual(v1.verdict, 'match')
  const second = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env),
    script: [
      { id: 'x1', action: 'workspace_set_status', args: { handle: 'h1_1', status: 'active' } },
      { id: 'n1', action: 'noop' },
    ],
  })
  const e = second.run.effects[0]
  assert.equal(e.ok, false)
  assert.equal(e.code, 'unresolved')
  assert.equal(second.run.end.finish, 'unresolved_blocked')
  const full = snapshotValue(env)
  const state = full.state
  assert.equal(state.items[itemId].version, 1)
  assert.equal(state.items[itemId].status, 'active')
  assert.ok(Object.hasOwn(full.pending, staged.operationId))
}))

// ---------- 入口、授权与普通入口 ----------
await test('工具与合成解析器：只给五个工作区动作；时间/调度/越权/额外字段拒绝', async () => {
  const names = toolsA.map((t) => t.name)
  assert.deepEqual(names, ['workspace_list', 'workspace_create', 'workspace_read', 'workspace_save', 'workspace_set_status'])
  const spec = JSON.parse(entryA())
  assert.deepEqual(spec.tools.map((t) => t.name), names)
  for (const action of ['schedule', 'enter', 'stop', 'time_set', 'time_read', 'time_cancel', 'workspace_delete']) {
    assert.equal(parseSynthetic({ id: 'x', action, args: {} }).kind, 'invalid', action)
  }
  assert.equal(parseSynthetic({ id: 'x', action: 'workspace_create', args: { title: 't', text: 'x', extra: 1 } }).kind, 'invalid')
  assert.equal(parseSynthetic({ id: 'x', action: 'workspace_list', args: { cursor: 5 } }).kind, 'invalid')
  assert.equal(parseSynthetic({ id: 'x', action: 'workspace_read', args: { handle: 'read10' } }).kind, 'invalid')
  assert.equal(parseSynthetic({ id: 'x', action: 'workspace_create', args: { title: 't' } }).kind, 'invalid')
  assert.equal(parseSynthetic({ id: 'x', action: 'noop', args: {} }).kind, 'invalid')
  assert.equal(parseSynthetic({ id: 'x', action: 'workspace_create', args: { title: 't', text: '' } }).kind, 'call')
  assert.equal(parseSynthetic('EMPTY_END').kind, 'empty_end')
})

await test('授权绑定：登记引用、路线、摘要、撤销、伪造入口、旧代次、重放', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w = nextWindow(env)
  assert.equal(env.scheduler.schedule('grant-0000000000000000', w, 'req-auth-0').code, 'grant')
  const gCloud = env.issueGrant({ route: { ...grantOf(env, g).route, kind: 'cloud' } })
  assert.equal(env.scheduler.schedule(gCloud, w, 'req-auth-1').code, 'route_not_supported')
  const gBadDigest = env.issueGrant({ route: { ...grantOf(env, g).route, toolsDigest: 'bad' } })
  assert.equal(env.scheduler.schedule(gBadDigest, w, 'req-auth-2').code, 'tools_mismatch')
  const gRevoked = env.issueGrant()
  env.scheduler.stop(gRevoked, 'revoked', 'req-auth-revoke')
  assert.equal(env.scheduler.schedule(gRevoked, w, 'req-auth-3').code, 'grant_revoked')
  const gForeignEnv = env.issueGrant({
    environment: { root: 'C:/foreign-root', control: 'C:/foreign-control', replica: 'C:/foreign-spare', keyGeneration: 'synthetic-key-gen-1' },
  })
  assert.equal(env.scheduler.schedule(gForeignEnv, w, 'req-auth-env').code, 'environment_mismatch')
  const slot = scheduleSlot(env, g, w)
  assert.equal(offerSlot(env, slot).result, 'offered')
  const good = issueProof(env, slot)
  const forged = { ...good, subject: 'other-subject' }
  assert.equal(env.scheduler.enter(slot, forged).result, 'denied')
  const { sig: _sig, ...fields } = good
  const badGen = env.authority.issue({ ...fields, generation: 'auth-0' })
  assert.equal(env.scheduler.enter(slot, badGen).result, 'denied')
  assert.equal(env.scheduler.get(slot).state, 'offered')
  const ent = env.scheduler.enter(slot, good)
  assert.equal(ent.result, 'accepted')
  // 重放：同一 random 被消费后，另一合法绑定也不能再用。
  env.scheduler.finish(ent.runId, 'closed', 'ended')
  const w2 = { from: w.until + 1000, until: w.until + 61_000 }
  const s2 = scheduleSlot(env, g, w2)
  env.advanceTo(w2.from)
  assert.equal(env.scheduler.offer(s2, env.scheduler.get(s2).seq).result, 'offered')
  const row2 = env.scheduler.get(s2)
  const replayProof = env.authority.issue({
    scope: env.cfg.scope, environment: fields.environment, slotId: s2, generation: row2.generation,
    subject: fields.subject, turnId: 'synthetic-turn-2', notBefore: row2.starts, notAfter: row2.ends, nonce: good.nonce,
  })
  assert.equal(env.scheduler.enter(s2, replayProof).result, 'denied')
}))

await test('普通入口只回固定受理结果，不泄露槽位、原因或内容', async () => withEnv(async (env) => {
  const ordinary = createOrdinaryEntry(env.scheduler)
  assert.deepEqual(Object.keys(ordinary).sort(), ['requestEnter', 'requestRevise', 'requestSchedule', 'requestStop'])
  const g = env.issueGrant()
  const res = ordinary.requestSchedule(g, nextWindow(env), 'req-ord-1')
  assert.deepEqual(res, { accepted: true })
  assert.deepEqual(Object.keys(res), ['accepted'])
  const bad = ordinary.requestSchedule(g, { from: env.now(), until: env.now() + 1 }, 'req-ord-2')
  assert.deepEqual(bad, { accepted: false })
  const text = JSON.stringify([res, bad])
  for (const leak of ['slot', 'grant', 'title', 'text', 'reason', 'exists', 'workspace']) {
    assert.equal(text.includes(leak), false, '普通入口不应回传 ' + leak)
  }
}))

// ---------- 首屏、不解锁与错误判读 ----------
await test('首屏与库存无关；进入/首屏结束不解锁工作区；不自动列目录', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const f0 = snapshotRelevantFiles(vaultFiles(env.cfg))
  let out = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env), script: [{ id: 'n1', action: 'noop' }],
  })
  const digestEmpty = out.run.end.firstScreenDigest
  assert.equal(out.run.end.finish, 'ended')
  assert.equal(out.run.end.opened, false)
  assert.equal(out.run.effects.length, 0)
  assert.deepEqual(snapshotRelevantFiles(vaultFiles(env.cfg)), f0, '未调用工作区动作不应解锁/写库')
  await seedItems(env, [{ title: '已有作品', text: 'SYN_EXISTING' }])
  const f1 = snapshotRelevantFiles(vaultFiles(env.cfg))
  out = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env), script: [{ id: 'n1', action: 'noop' }],
  })
  assert.equal(out.run.end.firstScreenDigest, digestEmpty, '首屏不得与库存相关')
  assert.equal(out.run.end.opened, false)
  assert.equal(out.run.effects.length, 0, '未主动 list 不应出现目录动作')
  assert.deepEqual(snapshotRelevantFiles(vaultFiles(env.cfg)), f1)
}))

await test('失败路径：显式 noop/空结束/自由文字/非法/超时/截断/无响应/发送失败分别处理', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const cases = [
    ['EMPTY_END', 'ended', null],
    ['FREE_TEXT:hello', 'unhandled_text', 'unhandled_text'],
    ['INVALID:bad', 'invalid_output', 'turn_failed'],
    ['TIMEOUT', 'timeout', 'turn_failed'],
    ['TRUNCATE:half', 'truncated', 'turn_failed'],
    ['NO_RESPONSE', 'no_response', 'turn_failed'],
    ['SEND_FAIL', 'send_failed', 'turn_failed'],
  ]
  for (const [marker, finish, label] of cases) {
    const script = [marker]
    const out = await runOpportunity(env, { grantRef: g, window: nextWindow(env), script })
    assert.equal(out.run.end.finish, finish, marker + ' → ' + out.run.end.finish)
    const labels = classify(script, out.run.effects, out.before, out.run.end)
    if (marker === 'EMPTY_END') {
      assert.ok(labels.labels.includes('noop'), '空结束应是 noop')
    } else {
      assert.equal(labels.labels.includes('noop'), false, marker + ' 不得记 noop')
      assert.ok(labels.labels.includes(label), marker + ' 缺 ' + label + ': ' + JSON.stringify(labels))
    }
  }
  // 显式 noop
  const scriptNoop = [{ id: 'n1', action: 'noop' }]
  const outNoop = await runOpportunity(env, { grantRef: g, window: nextWindow(env), script: scriptNoop })
  assert.equal(outNoop.run.end.finish, 'ended')
  assert.ok(classify(scriptNoop, outNoop.run.effects, outNoop.before, outNoop.run.end).labels.includes('noop'))
}))

// ---------- 读证、暂停/恢复、同轮多动作 ----------
await test('读甲改乙：乙没有读证被拒，甲的读证可用', async () => withEnv(async (env) => {
  await seedItems(env, [{ title: '甲', text: 'SYN_A' }, { title: '乙', text: 'SYN_B' }])
  const before = snapshotState(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
    { id: 's2', action: 'workspace_save', args: { handle: 'h1_2', text: 'SYN_B_EDIT' } },
    { id: 's1', action: 'workspace_save', args: { handle: 'h1_1', text: 'SYN_A_EDIT' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  const reads = out.run.effects.find((e) => e.action === 'workspace_read')
  assert.equal(reads.ok, true)
  const saves = out.run.effects.filter((e) => e.action === 'workspace_save')
  assert.equal(saves.length, 2)
  assert.equal(saves[0].ok, false)
  assert.equal(saves[0].code, 'read_required')
  assert.equal(saves[1].ok, true)
  const state = snapshotState(env)
  assert.equal(Object.values(state.items).find((x) => x.title === '甲').versions.at(-1).text, 'SYN_A_EDIT')
  assert.equal(Object.values(state.items).find((x) => x.title === '乙').versions.at(-1).text, 'SYN_B')
  const v = await verify(env, { before, operations: buildOperations(env, script, out.run.effects) })
  assert.equal(v.verdict, 'match')
}))

await test('显式历史读（即使等于头稿）不发写证', async () => withEnv(async (env) => {
  await seedItems(env, [{ title: '旧稿', text: 'SYN_V1' }])
  const before = snapshotState(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1', revision: 1 } },
    { id: 's1', action: 'workspace_save', args: { handle: 'h1_1', text: 'SYN_V2' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  const save = out.run.effects.find((e) => e.action === 'workspace_save')
  assert.equal(save.ok, false)
  assert.equal(save.code, 'read_required')
  assert.equal(snapshotState(env).items[Object.keys(before.items)[0]].versions.length, 1)
  const v = await verify(env, { before, operations: [] })
  assert.equal(v.verdict, 'match')
}))

await test('读失败清除该作品先前凭据', async () => withEnv(async (env) => {
  await seedItems(env, [{ title: '读失败', text: 'SYN_RF' }])
  const before = snapshotState(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
    { id: 'r2', action: 'workspace_read', args: { handle: 'h1_1', revision: 99 } },
    { id: 's1', action: 'workspace_save', args: { handle: 'h1_1', text: 'SYN_SHOULD_NOT' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  const reads = out.run.effects.filter((e) => e.action === 'workspace_read')
  assert.equal(reads[0].ok, true)
  assert.equal(reads[1].ok, false)
  const save = out.run.effects.find((e) => e.action === 'workspace_save')
  assert.equal(save.code, 'read_required')
  const v = await verify(env, { before, operations: [] })
  assert.equal(v.verdict, 'match')
}))

await test('读结果未送入后续模型请求：记 read_not_delivered', async () => withEnv(async (env) => {
  await seedItems(env, [{ title: '未交付', text: 'SYN_ND' }])
  const before = snapshotState(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
    'SEND_FAIL',
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  assert.equal(out.run.end.finish, 'send_failed')
  const labels = classify(script, out.run.effects, before, out.run.end)
  assert.ok(labels.labels.includes('read_not_delivered'), JSON.stringify(labels))
  assert.equal(labels.labels.includes('retrieved'), false)
  const v = await verify(env, { before, operations: [] })
  assert.equal(v.verdict, 'match')
}))

await test('暂停稿不能靠正文保存恢复；当前稿读证可改状态；恢复后须重读', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  let out = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env),
    script: [
      { id: 'c1', action: 'workspace_create', args: { title: '暂停', text: 'SYN_P1' } },
      { id: 'n0', action: 'noop' },
    ],
  })
  assert.equal(out.run.end.finish, 'ended')
  out = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env),
    script: [
      { id: 'l1', action: 'workspace_list', args: {} },
      { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
      { id: 'st1', action: 'workspace_set_status', args: { handle: 'h1_1', status: 'paused' } },
      { id: 'n1', action: 'noop' },
    ],
  })
  assert.equal(out.run.effects.find((e) => e.action === 'workspace_set_status').ok, true)
  const before = snapshotState(env)
  out = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env),
    script: [
      { id: 'l1', action: 'workspace_list', args: {} },
      { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
      { id: 's1', action: 'workspace_save', args: { handle: 'h1_1', text: 'SYN_P2' } },
      { id: 'st2', action: 'workspace_set_status', args: { handle: 'h1_1', status: 'active' } },
      { id: 'n1', action: 'noop' },
    ],
  })
  const save = out.run.effects.find((e) => e.action === 'workspace_save')
  assert.equal(save.ok, false)
  assert.equal(save.code, 'read_required')
  const status = out.run.effects.find((e) => e.action === 'workspace_set_status')
  assert.equal(status.ok, true)
  assert.equal(status.status, 'active')
  assert.equal(snapshotState(env).items[Object.keys(before.items)[0]].versions.length, 1)
  const v = await verify(env, { before, operations: buildOperations(env, [ { id:'r1', action:'workspace_read', args:{handle:'h1_1'} }, { id:'st2', action:'workspace_set_status', args:{handle:'h1_1',status:'active'} }, { id:'n1', action:'noop'} ], out.run.effects) })
  assert.equal(v.verdict, 'match')
}))

await test('同轮读甲、建乙、改丙：各自句柄/读证/结果分开记录', async () => withEnv(async (env) => {
  await seedItems(env, [
    { title: '甲', text: 'SYN_A' }, { title: '乙', text: 'SYN_B' }, { title: '丙', text: 'SYN_C' },
  ])
  const before = snapshotState(env)
  const script = [
    { id: 'l1', action: 'workspace_list', args: {} },
    { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
    { id: 'c1', action: 'workspace_create', args: { title: '乙新', text: 'SYN_D' } },
    { id: 'l2', action: 'workspace_list', args: {} },
    { id: 'r2', action: 'workspace_read', args: { handle: 'h3_3' } },
    { id: 's1', action: 'workspace_save', args: { handle: 'h3_3', text: 'SYN_C2' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  const labels = classify(script, out.run.effects, before, out.run.end)
  const byAction = (a) => labels.perEffect.filter((x) => x.action === a)
  assert.equal(byAction('workspace_read')[0].label, 'retrieved')
  assert.equal(byAction('workspace_create')[0].label, 'created')
  assert.equal(byAction('workspace_read')[1].label, 'retrieved')
  assert.equal(byAction('workspace_save')[0].label, 'continued_existing')
  const cId = Object.entries(before.items).find(([, it]) => it.title === '丙')[0]
  assert.equal(byAction('workspace_save')[0].itemId, cId)
  const state = snapshotState(env)
  assert.equal(Object.values(state.items).find((x) => x.title === '丙').versions.at(-1).text, 'SYN_C2')
  assert.equal(Object.values(state.items).find((x) => x.title === '甲').versions.at(-1).text, 'SYN_A')
  const v = await verify(env, { before, operations: buildOperations(env, script, out.run.effects) })
  assert.equal(v.verdict, 'match')
}))

await test('新增作品不触发预览请求：创建回合只多一个正常终止请求', async () => withEnv(async (env) => {
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title: '新', text: 'SYN_NEW' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  assert.equal(out.run.end.modelCalls, 2)
  assert.equal(out.run.end.finish, 'ended')
  assert.equal(out.run.end.wire.some((w) => typeof w === 'object' && /preview|confirm/.test(w.action ?? '')), false)
  const ops = fs.readFileSync(env.opsEvidence, 'utf8')
  assert.equal(/preview|confirm/.test(ops), false)
  assert.equal(Object.keys(snapshotState(env).items).length, 1)
}))

await test('开始后来信：默认继续，不撤销、不注入内容', async () => withEnv(async (env) => {
  const marker = 'SYN_LETTER_CANARY_88'
  let waits = 0
  const script = [
    'WAIT',
    { id: 'c1', action: 'workspace_create', args: { title: '来信中', text: 'SYN_STILL_HERE' } },
    'WAIT',
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, {
    grantRef: env.issueGrant(), window: nextWindow(env), script,
    onWaiting: (api) => { waits += 1; api.send({ type: 'letter', marker }) },
  })
  assert.equal(out.run.end.finish, 'ended')
  assert.equal(out.run.end.letters, 2)
  assert.equal(waits, 2)
  assert.equal(out.run.effects.find((e) => e.action === 'workspace_create').ok, true)
  assert.equal(Object.keys(snapshotState(env).items).length, 1)
  // 来信内容不得进入任何文件（UTF-8 或 UTF-16LE）。
  const needle = [Buffer.from(marker, 'utf8'), Buffer.from(marker, 'utf16le')]
  const scan = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const st = fs.lstatSync(full)
      if (st.isDirectory()) { scan(full); continue }
      const b = fs.readFileSync(full)
      for (const n of needle) assert.equal(b.includes(n), false, '来信标记意外落盘: ' + full)
    }
  }
  scan(env.base)
  assert.equal(JSON.stringify(out.run.end).includes(marker), false)
  assert.equal(JSON.stringify(out.run.effects).includes(marker), false)
}))

// ---------- 竞态、关闭、时钟与重开 ----------
await test('活跃期间撤销：模型回调不再继续，状态收尾', async () => withEnv(async (env) => {
  const script = [
    'WAIT',
    { id: 'c1', action: 'workspace_create', args: { title: '撤销', text: 'SYN_STOPPED' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, {
    grantRef: env.issueGrant(), window: nextWindow(env), script,
    onWaiting: (api) => api.stop(),
  })
  assert.equal(out.run.end.finish, 'stopped')
  assert.equal(out.run.effects.length, 0)
  assert.equal(env.scheduler.get(out.slotRef).state, 'closed')
}))

await test('进程异常/关闭超时：旧进程被终止，记录 unresolved', async () => withEnv(async (env) => {
  const out = await runOpportunity(env, {
    grantRef: env.issueGrant(), window: nextWindow(env), script: ['WAIT'], timeoutMs: 500,
  })
  assert.equal(out.run.killed, true)
  assert.equal(env.scheduler.get(out.slotRef).state, 'unresolved')
  assert.equal(env.scheduler.scopeBlocked(env.cfg.scope), true)
}))

await test('时钟跳变：时间不可信后拒绝 offer/enter，活跃机会转 unresolved', async () => {
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const slot = scheduleSlot(env, g, w)
    env.clock.wall += 5000 // 倒拨/跳时：墙钟与单调钟差超阈值
    assert.equal(env.scheduler.guard(), false)
    assert.equal(env.scheduler.offer(slot, env.scheduler.get(slot).seq).code, 'clock')
  })
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const slot = scheduleSlot(env, g, w)
    assert.equal(offerSlot(env, slot).result, 'offered')
    env.clock.mono += 5000
    const proof = issueProof(env, slot)
    const ent = env.scheduler.enter(slot, proof)
    assert.equal(ent.result, 'denied')
    assert.equal(ent.reason, 'clock')
  })
  await withEnv(async (env) => {
    let guardResult = null
    const out = await runOpportunity(env, {
      grantRef: env.issueGrant(), window: nextWindow(env), script: ['WAIT'],
      onWaiting: () => {
        env.clock.wall += 5000
        guardResult = env.scheduler.guard()
      },
    })
    assert.equal(guardResult, false)
    assert.equal(env.scheduler.get(out.slotRef).state, 'unresolved')
    assert.equal(env.scheduler.get(out.slotRef).reason, 'clock')
    assert.equal(out.run.end.finish, 'stopped')
  })
})

await test('调度锁互斥：同一目录不能同时开两个调度器；重开矩阵', async () => withEnv(async (env) => {
  assert.throws(() => new Scheduler({
    dir: path.join(env.base, 'sched'), grants: env.registry, authority: env.authority,
    now: () => env.now(), mono: () => env.clock.mono,
  }))
  const g = env.issueGrant()
  const w = nextWindow(env)
  const slot = scheduleSlot(env, g, w)
  assert.equal(offerSlot(env, slot).result, 'offered')
  const ent = enterSlot(env, slot)
  assert.equal(ent.res.result, 'accepted')
  reopenScheduler(env)
  assert.equal(env.scheduler.get(slot).state, 'unresolved')
  assert.equal(env.scheduler.get(slot).reason, 'process_lost')
  assert.equal(env.scheduler.finish(ent.res.runId, 'closed', 'late').result, 'stale')
}))

await test('重复唤醒不产生第二次运行；旧 runId 迟到结算被拒', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w = nextWindow(env)
  const slot = scheduleSlot(env, g, w)
  assert.equal(offerSlot(env, slot).result, 'offered')
  const again = env.scheduler.offer(slot, env.scheduler.get(slot).seq)
  assert.equal(again.result, 'alreadyOffered')
  assert.equal(env.scheduler.events(slot).filter((e) => e.state === 'active').length, 0)
  const script = [{ id: 'n1', action: 'noop' }]
  const ent = enterSlot(env, slot)
  const run = startPrivateChild(env, { slotRef: slot, runId: ent.res.runId, script })
  const done = await run.done
  assert.equal(done.end.finish, 'ended')
  const late = env.scheduler.finish(ent.res.runId, 'closed', 'late')
  assert.equal(late.result, 'stale')
}))

// ---------- 仓库边界与隐私 ----------
await test('隐私标记不落盘：加密库之外的所有文件、失败请求、证据与核验结果', async () => withEnv(async (env) => {
  const title = 'SYN_CANARY_TITLE_7319'
  const body = 'SYN_CANARY_BODY_5521'
  const free = 'SYN_CANARY_FREE_7742'
  const g = env.issueGrant()
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title, text: body } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: g, window: nextWindow(env), script })
  assert.ok(!out.runApi.child.spawnargs.join(' ').includes(title))
  assert.ok(!out.runApi.child.spawnargs.join(' ').includes(body))
  const opsText = fs.readFileSync(env.opsEvidence, 'utf8')
  assert.equal(opsText.includes(title), false)
  assert.equal(opsText.includes(body), false)
  assert.ok(opsText.split('\n').filter(Boolean).some((l) => JSON.parse(l).type === 'prepared'))
  const v = await verify(env, { before: out.before, operations: buildOperations(env, script, out.run.effects) })
  assert.equal(v.verdict, 'match')
  assert.equal(JSON.stringify(v).includes(title), false)
  assert.equal(JSON.stringify(v).includes(body), false)
  // 再来一次失败的合成请求（自由文字），确认失败请求标记也不落盘。
  const out2 = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env), script: ['FREE_TEXT:' + free],
  })
  assert.equal(out2.run.end.finish, 'unhandled_text')
  const needles = [title, body, free].flatMap((s) => [Buffer.from(s, 'utf8'), Buffer.from(s, 'utf16le')])
  const scan = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const st = fs.lstatSync(full)
      if (st.isDirectory()) { scan(full); continue }
      const b = fs.readFileSync(full)
      for (const n of needles) assert.equal(b.includes(n), false, '标记落盘: ' + full)
    }
  }
  scan(env.base)
}))

await test('核验器：已有未纳入操作的额外写入判 mismatch；待确认不报 match；热日志/未关闭/缺库不可核验', async () => {
  await withEnv(async (env) => {
    const script = [
      { id: 'c1', action: 'workspace_create', args: { title: '额外', text: 'SYN_EXTRA' } },
      { id: 'n1', action: 'noop' },
    ]
    const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
    const vEmpty = await verify(env, { before: out.before, operations: [] })
    assert.equal(vEmpty.verdict, 'mismatch')
    const vOk = await verify(env, { before: out.before, operations: buildOperations(env, script, out.run.effects) })
    assert.equal(vOk.verdict, 'match')
  })
  await withEnv(async (env) => {
    const vv = vault(env.cfg)
    vv.switchAccess(true)
    const v = await verify(env, { before: { items: {}, receipts: {}, nextSeq: 1 }, operations: [] })
    assert.notEqual(v.verdict, 'match')
    assert.ok(v.reasons.includes('epoch_open'), JSON.stringify(v))
    vv.switchAccess(false)
  })
  await withEnv(async (env) => {
    await seedItems(env, [{ title: 'h', text: 'SYN_H' }])
    const out = await runOpportunity(env, {
      grantRef: env.issueGrant(), window: nextWindow(env), script: [{ id: 'n1', action: 'noop' }],
    })
    fs.writeFileSync(path.join(env.cfg.root, 'desk.sqlite-journal'), Buffer.from([1, 2, 3]))
    const v = await verify(env, { before: out.before, operations: [] })
    assert.notEqual(v.verdict, 'match')
    assert.ok(v.reasons.includes('hot_journal'), JSON.stringify(v))
  })
  await withEnv(async (env) => {
    fs.rmSync(env.cfg.root, { recursive: true, force: true })
    const v = await verify(env, { before: { items: {}, receipts: {}, nextSeq: 1 }, operations: [] })
    assert.notEqual(v.verdict, 'match')
    assert.equal(v.verdict, 'indeterminate')
  })
})

// ---------- 控制面幂等、多预约与预算 ----------
await test('控制面：同键同载荷返回原结果，同键异载荷拒绝；多笔不重叠未来预约', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w1 = nextWindow(env)
  const a = env.scheduler.schedule(g, w1, 'req-idem-1')
  const a2 = env.scheduler.schedule(g, w1, 'req-idem-1')
  assert.deepEqual(a2, a)
  const diff = env.scheduler.schedule(g, { from: w1.from + 5000, until: w1.until + 5000 }, 'req-idem-1')
  assert.equal(diff.code, 'request_conflict')
  const w2 = { from: w1.until + 1000, until: w1.until + 61_000 }
  const b = env.scheduler.schedule(g, w2, 'req-idem-2')
  assert.equal(b.ok, true)
  assert.notEqual(b.slotRef, a.slotRef)
  const overlap = env.scheduler.schedule(g, { from: w2.from + 1000, until: w2.from + 2000 }, 'req-idem-3')
  assert.equal(overlap.code, 'overlap')
  const s1 = a.slotRef
  assert.equal(env.scheduler.stop(s1, 'revoked', 'req-stop-idem').result, 'accepted')
  const stop2 = env.scheduler.stop(s1, 'revoked', 'req-stop-idem')
  assert.equal(stop2.result, 'accepted')
  const stopConflict = env.scheduler.stop(s1, 'paused', 'req-stop-idem')
  assert.equal(stopConflict.code, 'request_conflict')
}))

await test('作用域内 offered/active 至多一个；busy 时旧机会不自动让位', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w1 = nextWindow(env)
  const s1 = scheduleSlot(env, g, w1)
  const w2 = { from: w1.until + 1000, until: w1.until + 61_000 }
  const s2 = env.scheduler.schedule(g, w2, 'req-busy-2').slotRef
  assert.ok(s2)
  assert.equal(offerSlot(env, s1).result, 'offered')
  env.advanceTo(w2.from)
  const secondOffer = env.scheduler.offer(s2, env.scheduler.get(s2).seq)
  assert.equal(secondOffer.result, 'blocked')
  assert.equal(secondOffer.reason, 'busy')
  assert.equal(env.scheduler.get(s1).state, 'offered')
  // 旧机会明确结束后，下一笔才能开放。
  env.scheduler.stop(s1, 'revoked', 'req-busy-stop')
  assert.equal(env.scheduler.offer(s2, env.scheduler.get(s2).seq).result, 'offered')
}))

await test('create 不授予当前稿读证；只有读结果交付后 save 才可用', async () => withEnv(async (env) => {
  const before = snapshotState(env)
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title: '新', text: 'SYN_CREATE_NOREAD' } },
    { id: 's1', action: 'workspace_save', args: { handle: 'h1_1', text: 'SYN_SHOULD_FAIL' } },
    { id: 'r1', action: 'workspace_read', args: { handle: 'h1_1' } },
    { id: 's2', action: 'workspace_save', args: { handle: 'h1_1', text: 'SYN_AFTER_READ' } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  const saves = out.run.effects.filter((e) => e.action === 'workspace_save')
  assert.equal(saves[0].ok, false)
  assert.equal(saves[0].code, 'read_required')
  assert.equal(saves[1].ok, true)
  const state = snapshotState(env)
  const it = Object.values(state.items)[0]
  assert.equal(it.versions.at(-1).text, 'SYN_AFTER_READ')
  const v = await verify(env, { before, operations: buildOperations(env, script, out.run.effects) })
  assert.equal(v.verdict, 'match')
}))

await test('预算/轮数上限：超限即停，不追加、不重抽', async () => {
  await withEnv(async (env) => {
    const g = env.issueGrant({ budget: { maxRounds: 1, maxActions: 8, maxWallMs: 60_000 } })
    const script = [
      { id: 'c1', action: 'workspace_create', args: { title: '轮数', text: 'SYN_ROUNDS' } },
      { id: 'n1', action: 'noop' },
    ]
    const out = await runOpportunity(env, { grantRef: g, window: nextWindow(env), script })
    assert.equal(out.run.end.finish, 'budget_exceeded')
    assert.equal(out.run.end.modelCalls, 1)
    assert.equal(Object.keys(snapshotState(env).items).length, 1)
    const labels = classify(script, out.run.effects, out.before, out.run.end)
    assert.ok(labels.labels.includes('turn_failed'))
  })
  await withEnv(async (env) => {
    const g = env.issueGrant({ budget: { maxRounds: 8, maxActions: 1, maxWallMs: 60_000 } })
    const script = [
      { id: 'c1', action: 'workspace_create', args: { title: '动作', text: 'SYN_ACTIONS' } },
      { id: 'l1', action: 'workspace_list', args: {} },
      { id: 'n1', action: 'noop' },
    ]
    const out = await runOpportunity(env, { grantRef: g, window: nextWindow(env), script })
    assert.equal(out.run.end.finish, 'budget_exceeded')
    assert.equal(out.run.effects.some((e) => e.action === 'workspace_list'), false)
    assert.equal(out.run.end.actionCount, 1)
  })
})

await test('活动中只能先停再另约；停后调度器仍可应答（调度锁与写锁分离）', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w1 = nextWindow(env)
  const s1 = scheduleSlot(env, g, w1)
  assert.equal(offerSlot(env, s1).result, 'offered')
  const ent = enterSlot(env, s1)
  assert.equal(ent.res.result, 'accepted')
  const row = env.scheduler.get(s1)
  const rev = env.scheduler.revise(s1, row.seq, { from: w1.until + 1000, until: w1.until + 61_000 }, 'req-act-rev')
  assert.equal(rev.code, 'too_late')
  // 子进程先写入（取得作品写锁），停在 WAIT；期间调度器仍能 stop。
  let stoppedByScheduler = false
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title: '锁分离', text: 'SYN_LOCK' } },
    'WAIT',
    { id: 'n1', action: 'noop' },
  ]
  const run = startPrivateChild(env, {
    slotRef: s1, runId: ent.res.runId, script,
    onWaiting: (api) => {
      const r = env.scheduler.stop(s1, 'revoked', 'req-act-stop')
      stoppedByScheduler = r.result === 'accepted'
      api.stop()
    },
  })
  const done = await run.done
  assert.equal(stoppedByScheduler, true)
  assert.equal(done.end.finish, 'stopped')
  assert.equal(env.scheduler.get(s1).state, 'closed')
  const w2 = { from: w1.until + 1000, until: w1.until + 61_000 }
  const s2 = env.scheduler.schedule(g, w2, 'req-act-next')
  assert.equal(s2.ok, true)
}))

await test('未进入、明确不进、入口过期、调度失败分别区分', async () => {
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const s = scheduleSlot(env, g, w)
    assert.equal(offerSlot(env, s).result, 'offered')
    assert.equal(env.scheduler.decline(s, 'req-decline-1').result, 'declined')
    assert.deepEqual(schedulerLabels(env.scheduler.get(s)), ['declined'])
  })
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const s = scheduleSlot(env, g, w)
    assert.equal(offerSlot(env, s).result, 'offered')
    env.advanceTo(w.until + 1)
    const proof = issueProof(env, s, { notBefore: w.from, notAfter: w.until })
    const ent = env.scheduler.enter(s, proof)
    assert.equal(ent.result, 'denied')
    assert.equal(ent.reason, 'window')
    assert.ok(schedulerLabels(env.scheduler.get(s), ent).includes('enter_expired'))
    env.scheduler.tick()
    assert.equal(env.scheduler.get(s).state, 'not_entered')
    assert.ok(schedulerLabels(env.scheduler.get(s)).includes('not_entered'))
  })
  await withEnv(async (env) => {
    const g = env.issueGrant()
    const w = nextWindow(env)
    const s = scheduleSlot(env, g, w)
    assert.equal(offerSlot(env, s).result, 'offered')
    const ent = enterSlot(env, s)
    assert.equal(ent.res.result, 'accepted')
    reopenScheduler(env)
    assert.equal(env.scheduler.get(s).state, 'unresolved')
    assert.ok(schedulerLabels(env.scheduler.get(s)).includes('scheduler_failed'))
  })
})

await test('重开矩阵：预约保留、关闭保留、收尾/运行中转未决、未决保持', async () => withEnv(async (env) => {
  const g = env.issueGrant()
  const w1 = nextWindow(env)
  const s1 = scheduleSlot(env, g, w1)
  reopenScheduler(env)
  assert.equal(env.scheduler.get(s1).state, 'scheduled')
  assert.equal(env.scheduler.stop(s1, 'revoked', 'req-reopen-cancel').result, 'accepted')
  assert.equal(env.scheduler.get(s1).state, 'cancelled')
  // closed 机会跨重开保持 closed。
  const out = await runOpportunity(env, {
    grantRef: g, window: nextWindow(env), script: [{ id: 'n1', action: 'noop' }],
  })
  assert.equal(env.scheduler.get(out.slotRef).state, 'closed')
  // closing 跨重开转未决。
  const w3 = nextWindow(env)
  const s3 = scheduleSlot(env, g, w3)
  assert.equal(offerSlot(env, s3).result, 'offered')
  const ent = enterSlot(env, s3)
  assert.equal(ent.res.result, 'accepted')
  assert.equal(env.scheduler.stop(s3, 'revoked', 'req-reopen-closing').result, 'accepted')
  assert.equal(env.scheduler.get(s3).state, 'closing')
  reopenScheduler(env)
  assert.equal(env.scheduler.get(s3).state, 'unresolved')
  assert.equal(env.scheduler.get(s3).reason, 'process_lost')
  reopenScheduler(env)
  assert.equal(env.scheduler.get(s3).state, 'unresolved')
  assert.equal(env.scheduler.get(out.slotRef).state, 'closed')
}))

await test('写入前先持久关联：prepared 行先于 result，含承诺不含正文', async () => withEnv(async (env) => {
  const title = 'SYN_PREP_TITLE_1'
  const body = 'SYN_PREP_BODY_2'
  const script = [
    { id: 'c1', action: 'workspace_create', args: { title, text: body } },
    { id: 'n1', action: 'noop' },
  ]
  const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
  const lines = fs.readFileSync(env.opsEvidence, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const prep = lines.find((l) => l.type === 'prepared' && l.action === 'workspace_create')
  assert.ok(prep, '缺少 prepared 记录')
  const result = lines.find((l) => l.type === 'result' && l.operationId === prep.operationId)
  assert.ok(result, '缺少 result 记录')
  assert.ok(lines.indexOf(prep) < lines.indexOf(result), 'prepared 必须先于 run/result 持久')
  assert.equal(/^[a-f0-9]{64}$/.test(prep.commitment), true)
  assert.equal(JSON.stringify(lines).includes(body), false)
  assert.equal(JSON.stringify(lines).includes(title), false)
  assert.equal(out.run.effects[0].ok, true)
}))

await test('待确认稿内容同样不落明文（首次保存即加密）', async () => withEnv(async (env) => {
  const marker = 'SYN_PENDING_PLAINTEXT_991'
  const s = await stageOnlyWrite(env, { action: 'workspace_create', args: { title: '暂存', text: marker } })
  assert.equal(s.res.code, 'commit_unknown')
  const needle = [Buffer.from(marker, 'utf8'), Buffer.from(marker, 'utf16le')]
  const scan = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const st = fs.lstatSync(full)
      if (st.isDirectory()) { scan(full); continue }
      const b = fs.readFileSync(full)
      for (const n of needle) assert.equal(b.includes(n), false, '待确认稿明文落盘: ' + full)
    }
  }
  scan(env.base)
}))

await test('证据区不可写：动作前停止，不产生任何写', async () => withEnv(async (env) => {
  const before = snapshotState(env)
  const badDir = path.join(env.base, 'evidence', 'not-a-file')
  fs.mkdirSync(badDir)
  const out = await runOpportunity(env, {
    grantRef: env.issueGrant(), window: nextWindow(env),
    script: [
      { id: 'c1', action: 'workspace_create', args: { title: '不该写', text: 'SYN_EVIDENCE_FAIL' } },
      { id: 'n1', action: 'noop' },
    ],
    evidenceFile: badDir,
  })
  assert.ok(['error', 'unresolved'].includes(out.run.end.finish), out.run.end.finish)
  assert.equal(out.run.effects.some((e) => e.ok === true), false)
  assert.deepEqual(snapshotState(env), before)
  assert.equal(env.scheduler.get(out.slotRef).state, 'unresolved')
}))

await test('未知计数：错误密钥/缺库/热日志/未关闭 epoch/待确认不报零未知；超时与子进程异常计 unknown', async () => {
  await withEnv(async (env) => {
    const script = [
      { id: 'c1', action: 'workspace_create', args: { title: '未知计数', text: 'SYN_UNKNOWN_1' } },
      { id: 'n1', action: 'noop' },
    ]
    const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
    const before = out.before
    const ops = buildOperations(env, script, out.run.effects)
    assert.equal(ops.length, 1)
    const good = await verify(env, { before, operations: ops })
    assert.equal(good.verdict, 'match')
    assert.equal(good.counts.still_unknown, 0)
    assert.deepEqual(good.categories, ['confirmed'])
    // 错误密钥：无法取得可认证快照，全部计 still_unknown。
    const wrong = verifySealed({
      paths: env.cfg, keyBase64: randomBytes(32).toString('base64'), scope: env.cfg.scope,
      before, operations: ops,
    })
    assert.equal(wrong.verdict, 'indeterminate')
    assert.equal(wrong.operations, ops.length)
    assert.equal(wrong.counts.still_unknown, ops.length)
    assert.deepEqual(wrong.categories, ['still_unknown'])
    // 热日志：不可核验，但未知计数必须反映期望操作数。
    const journal = path.join(env.cfg.root, 'desk.sqlite-journal')
    fs.writeFileSync(journal, Buffer.from([1, 2, 3]))
    const hot = await verify(env, { before, operations: ops })
    fs.rmSync(journal, { force: true })
    assert.ok(hot.reasons.includes('hot_journal'), JSON.stringify(hot))
    assert.equal(hot.counts.still_unknown, ops.length)
    assert.deepEqual(hot.categories, ['still_unknown'])
    // 未关闭 epoch：可读但不能确认最终状态，全部计 unknown。
    const openVault = vault(env.cfg)
    openVault.switchAccess(true)
    const opened = await verify(env, { before, operations: ops })
    openVault.switchAccess(false)
    assert.ok(opened.reasons.includes('epoch_open'), JSON.stringify(opened))
    assert.equal(opened.counts.still_unknown, ops.length)
    assert.deepEqual(opened.categories, ['still_unknown'])
    // 缺库。
    fs.rmSync(env.cfg.root, { recursive: true, force: true })
    const missing = await verify(env, { before, operations: ops })
    assert.equal(missing.verdict, 'indeterminate')
    assert.equal(missing.counts.still_unknown, ops.length)
    assert.deepEqual(missing.categories, ['still_unknown'])
  })
  // 待确认稿：staged 是独立状态，不是 still_unknown。
  await withEnv(async (env) => {
    const before = snapshotState(env)
    const st = await stageOnlyWrite(env, { action: 'workspace_create', args: { title: '', text: 'SYN_PENDING_UNKNOWN' } })
    const v = await verify(env, {
      before,
      operations: [{ operationId: st.operationId, kind: 'workspace_create', itemId: null, args: { title: '', text: 'SYN_PENDING_UNKNOWN' } }],
    })
    assert.ok(v.reasons.includes('pending_present'))
    assert.deepEqual(v.categories, ['staged'])
    assert.equal(v.counts.staged, 1)
    assert.equal(v.counts.still_unknown, 0)
  })
  // harness 超时 / 子进程异常兜底，以及 verifier-child 自身 catch 路径。
  await withEnv(async (env) => {
    const script = [
      { id: 'c1', action: 'workspace_create', args: { title: '超时', text: 'SYN_TIMEOUT_UNKNOWN' } },
      { id: 'n1', action: 'noop' },
    ]
    const out = await runOpportunity(env, { grantRef: env.issueGrant(), window: nextWindow(env), script })
    const ops = buildOperations(env, script, out.run.effects)
    const hang = fileURLToPath(new URL('./verifier-hang.mjs', import.meta.url))
    const crash = fileURLToPath(new URL('./verifier-crash.mjs', import.meta.url))
    const t = await verify(env, { before: out.before, operations: ops, timeoutMs: 400, verifierScript: hang })
    assert.ok(t.reasons.includes('timeout'), JSON.stringify(t))
    assert.equal(t.operations, ops.length)
    assert.equal(t.counts.still_unknown, ops.length)
    assert.deepEqual(t.categories, ['still_unknown'])
    const c = await verify(env, { before: out.before, operations: ops, timeoutMs: 3000, verifierScript: crash })
    assert.ok(c.reasons.includes('verifier_exit'), JSON.stringify(c))
    assert.equal(c.operations, ops.length)
    assert.equal(c.counts.still_unknown, ops.length)
    assert.deepEqual(c.categories, ['still_unknown'])
    // 直接给 verifier-child 一个会让 verifySealed 抛错的句柄；它仍按期望操作数报未知。
    const bad = await invokeVerifier({
      paths: env.cfg, keyBase64: env.cfg.key.toString('base64'), scope: env.cfg.scope,
      before: out.before, operations: [null],
    }, { timeoutMs: 5000 })
    assert.equal(bad.verdict, 'indeterminate')
    assert.ok(bad.reasons.some((r) => r.startsWith('verifier_error:')), JSON.stringify(bad))
    assert.equal(bad.operations, 1)
    assert.equal(bad.counts.still_unknown, 1)
    assert.deepEqual(bad.categories, ['still_unknown'])
  })
})

// ---------- 结果 ----------
process.stdout.write(`\n实测 ${passed}/${passed + failed.length} 通过\n`)
if (failed.length) {
  for (const [name, msg] of failed) process.stdout.write('  - ' + name + ': ' + msg + '\n')
  process.exitCode = 1
}
