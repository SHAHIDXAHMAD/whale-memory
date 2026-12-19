import assert from 'node:assert/strict'
import test from 'node:test'
import { eraseExperience, selfExperience as exp } from '../packages/core/index.js'
import { memory, row, writeLines } from './_char-self-experience.mjs'

const full = { includeSealed: true, reason: '核对虚构航海日志' }
const emptyPage = { rows: [], next: null, hasMore: false, total: 0 }
const ids = rows => rows.map(r => r.id)
async function collect(dir, opts) {
  const rows = []
  for await (const item of exp.iterate(dir, opts)) rows.push(item)
  return rows
}

test('声明中的 internals 保留旧行身份与默认值，现代行去掉派生字段', t => {
  const { WEIGHTS, FILE, normalize, legacyId } = exp.internals
  assert.equal(FILE, 'self-experience.jsonl')
  assert.deepEqual(WEIGHTS, new Set(['important', 'normal', 'minor']))
  assert.equal(normalize(null), null)
  assert.equal(normalize(row('bad key', '风铃')), null)
  const old = { at: '2024-03-01T10:12:34.000Z', text: '鸣钟', thought: '有风', weight: 'unknown' }
  const id = 'exp_legacy_20240301101234_34768977'
  assert.equal(legacyId(old), id)
  assert.equal(legacyId({ ...old, weight: 'minor' }), id)
  assert.notEqual(legacyId({ ...old, thought: '无风' }), id)
  const expected = {
    id, formerId: 'exp_legacy_202403011012', at: old.at, day: '2024-03-01',
    author: 'self', source: 'own-time', kind: '其它', weight: 'normal', status: 'kept', legacy: true,
    then: { text: '鸣钟', thought: '有风', scene: '', feeling: [], unfinished: '', quote: null, state: null }, later: []
  }
  assert.deepEqual(normalize(old), expected)
  assert.deepEqual(exp.currentView(memory(t, [old]), expected.formerId), expected)
  const modern = row('bell', '鸣钟')
  assert.deepEqual(normalize({ ...modern, later: null, duplicateOf: 'fake', links: [], legacy: true }), modern)
})

test('空库的默认与全量形状，空页也校验理由和游标', async t => {
  const dir = memory(t)
  assert.equal(exp.badLines(dir), 0)
  assert.deepEqual(exp.readTimeline(dir), { rows: [] })
  assert.deepEqual(exp.readTimeline(dir, full), { rows: [], sealedHidden: 0 })
  assert.deepEqual(exp.readTimeline(dir, { ...full, id: 'lost' }), { rows: [] })
  assert.equal(exp.currentView(dir, 'lost'), null)
  assert.deepEqual(exp.pendingLegacyEvents(dir), [])
  assert.deepEqual(await collect(dir), [])
  assert.deepEqual(await exp.page(dir), emptyPage)
  await assert.rejects(exp.page(dir, { after: 'lost' }), { code: 'PAGE_CURSOR_UNKNOWN' })
  const noReason = { includeSealed: true, reason: '  ' }
  const error = { code: 'SEALED_REASON_REQUIRED' }
  await assert.rejects(exp.page(dir, noReason), error)
  await assert.rejects(collect(dir, noReason), error)
  assert.throws(() => exp.readTimeline(dir, noReason), error)
})

test('混合坏行隔开有效行，宽容读取后再翻页仍按严格口径拒绝', async t => {
  const a = row('a', '第一张帆')
  const b = row('b', '第二张帆')
  const dir = memory(t, ['  ', a, '{"断裂":', null, { ...a, imagined: true }, row('空 格', '裂帆'), '', b])
  assert.equal(exp.badLines(dir), 4)
  const error = { code: 'EXPERIENCE_CORRUPT', bad: 4 }
  assert.throws(() => exp.loadAll(dir), { ...error, message: /其中 1 行是想象/ })
  assert.throws(() => exp.readTimeline(dir, { limit: 0 }), error)
  const opts = { allowCorrupt: true }
  assert.deepEqual(await collect(dir, opts), [a, b])
  assert.deepEqual(await exp.page(dir, { ...opts, after: 'a' }), { rows: [b], total: 2, next: null, hasMore: false })
  await assert.rejects(exp.page(dir), error)
  await assert.rejects(exp.iterate(dir).next(), error)
})

test('分页的非相邻重复 id 游标记录跨距，字符串游标从首次出现处续读', async t => {
  const first = row('a', '北帆')
  const mid = row('b', '渡口')
  const copy = row('a', '南帆')
  const last = row('c', '远港')
  const dir = memory(t, [first, mid, copy, last])
  const page = await exp.page(dir, { limit: 3 })
  assert.deepEqual(page, {
    rows: [first, mid, { ...copy, duplicateOf: 'a' }], next: { id: 'a', n: 3 }, hasMore: true, total: 4
  })
  assert.deepEqual(await exp.page(dir, { after: page.next }), { rows: [last], next: null, hasMore: false, total: 4 })
  assert.deepEqual(ids((await exp.page(dir, { after: 'a' })).rows), ['b', 'a', 'c'])
  assert.deepEqual(exp.currentView(dir, 'a'), first)
})

test('重复 id 之间的一行封存后旧游标失效，从头翻页仍能看到末行', async t => {
  const dir = memory(t, [row('a', '北帆'), row('b', '渡口'), row('a', '南帆'), row('c', '远港')])
  const { next } = await exp.page(dir, { limit: 3 })
  assert.deepEqual(next, { id: 'a', n: 3 })
  assert.equal(exp.setSealed(dir, { id: 'b' }).ok, true)
  // 已修：旧跨距指向的已不是原 id，明确报游标失效。
  await assert.rejects(exp.page(dir, { after: next }), { code: 'PAGE_CURSOR_UNKNOWN' })
  const fresh = await exp.page(dir, { limit: 2 })
  assert.deepEqual(fresh.next, { id: 'a', n: 2 })
  assert.deepEqual(ids((await exp.page(dir, { after: fresh.next })).rows), ['c'])
})

test('历史切片按时刻含端点，同刻内嵌后记优先，想起次数仅取事件', async t => {
  const at = '2024-03-02T00:00:00.000Z'
  const id = 'kite'
  const original = row(id, '放纸鸢')
  const early = { at: original.at, thought: '试飞' }
  const inline = { at, thought: '换线' }
  const event = { id, at, day: '2024-03-02', thought: '收线' }
  const future = { ...event, at: '2024-03-02T00:00:00.001Z', thought: '挂起' }
  const dir = memory(t, [{ ...original, later: [inline, early], recalls: 7, lastRecalledAt: future.at }])
  writeLines(dir, 'later-events.jsonl', [future, event])
  writeLines(dir, 'recall-events.jsonl', [{ id, at }, { id, at: future.at }])
  const expected = { ...original, later: [early, inline, event], viewAsOf: at, recalls: 1, lastRecalledAt: at }
  assert.deepEqual(exp.currentView(dir, id, { asOf: at }), expected)
  assert.deepEqual(exp.loadAll(dir, { asOf: new Date(at) }), [expected])
  assert.deepEqual(await collect(dir, { asOf: at }), [expected])
  assert.deepEqual((await exp.page(dir, { asOf: at })).rows, [expected])
  assert.deepEqual(exp.currentView(dir, id, { asOf: original.at }), {
    ...original, later: [early], viewAsOf: original.at
  })
})

test('时间线先筛日期再取文件尾，后来封存的行在历史全量视图不计入隐藏数', t => {
  const rows = [row('new', '风', '2024-03-03'), row('old', '雨'), row('mid', '雾', '2024-03-02')]
  const dir = memory(t, rows)
  assert.deepEqual(exp.readTimeline(dir, { limit: 2 }), { rows: rows.slice(1) })
  assert.deepEqual(exp.readTimeline(dir, { from: '2024-03-02', limit: 1 }), { rows: [rows[2]] })
  const asOf = rows[0].at
  const seal = { at: '2024-03-04T00:00:00.000Z', day: '2024-03-04', note: '藏雨' }
  writeLines(dir, 'seal-events.jsonl', [{ id: 'old', action: 'seal', ...seal }])
  assert.equal(exp.currentView(dir, 'old', { asOf }), null)
  assert.deepEqual(exp.readTimeline(dir, { ...full, asOf, to: '2024-03-01' }), {
    rows: [{ ...rows[1], viewAsOf: asOf, sealed: { ...seal, afterAsOf: true } }], sealedHidden: 0
  })
  assert.deepEqual(exp.readTimeline(dir, { ...full, limit: 0, from: '2024-03-03' }), { rows: [], sealedHidden: 1 })
})

test('跨页引用按 24 个码点截断，封存和解封均刷新摘要与双向联想', async t => {
  const prefix = '云'.repeat(23) + '🐋'
  const a = row('a', prefix + '尾')
  const b = row('b', '回航', undefined, { refs: ['a'] })
  const dir = memory(t, [a, b])
  const link = exp.linkExperiences(dir, { from: 'a', to: 'b', reason: '  认帆  ' })
  assert.deepEqual(link, { ok: true, noop: false, from: 'a', to: 'b', at: link.at })
  assert.deepEqual(exp.linkExperiences(dir, { from: 'b', to: 'a', reason: '新理由' }), { ok: true, noop: true })
  const pointer = { id: 'a', day: a.day, text: prefix + '…' }
  const before = await exp.page(dir, { after: 'a' })
  assert.deepEqual(before.rows[0].refsInfo, [pointer])
  assert.deepEqual(before.rows[0].links, [{ ...pointer, reason: '认帆', linkDay: new Date(link.at).toLocaleDateString('sv-SE') }])
  assert.deepEqual(exp.currentView(dir, 'a').citedBy, [{ id: 'b', day: b.day, text: '回航' }])
  assert.deepEqual(exp.setSealed(dir, { id: 'a', dryRun: true }), { ok: true, id: 'a', sealed: true, noop: false, dryRun: true })
  assert.deepEqual(await exp.page(dir, { after: 'a' }), before)
  assert.equal(exp.setSealed(dir, { id: 'a' }).noop, false)
  assert.deepEqual(exp.setSealed(dir, { id: 'a' }), { ok: true, id: 'a', sealed: true, noop: true })
  await assert.rejects(exp.page(dir, { after: 'a' }), { code: 'PAGE_CURSOR_UNKNOWN' })
  assert.deepEqual((await exp.page(dir)).rows, [row('b', '回航')])
  const hidden = [{ id: 'a', sealed: true }]
  assert.deepEqual(exp.currentView(dir, 'b', full), { ...b, refsInfo: hidden, links: hidden })
  assert.equal(exp.setSealed(dir, { id: 'a', sealed: false }).noop, false)
  assert.deepEqual(await exp.page(dir, { after: 'a' }), before)
})

test('封存再撤回重复 id，历史全量也找不到，存活引用从 sealed 变 missing', async t => {
  const a = row('a', '鲸笛')
  const b = row('b', '余音', undefined, { refs: ['a'] })
  const dir = memory(t, [a, b, row('a', '鲸笛副本')])
  assert.equal(exp.markRecalled(dir, 'a'), true)
  assert.equal(exp.reviseExperience(dir, { id: 'a', thought: '回声' }).ok, true)
  assert.equal(exp.setSealed(dir, { id: 'a' }).ok, true)
  assert.deepEqual(exp.currentView(dir, 'b', full).refsInfo, [{ id: 'a', sealed: true }])
  assert.deepEqual(ids((await exp.page(dir, full)).rows), ['a', 'b', 'a'])
  const erase = () => eraseExperience(dir, { id: 'a', actor: '虚构船长', reason: '撤回试音' })
  const { removed } = erase()
  assert.deepEqual([removed.records, removed.duplicates, removed.later, removed.recall], [2, 1, 1, 1])
  assert.equal(erase().alreadyGone, true)
  assert.equal(exp.currentView(dir, 'a', { ...full, asOf: a.at }), null)
  assert.deepEqual(exp.recall(dir, '鲸笛', full), [])
  assert.deepEqual((await exp.page(dir, full)).rows, [{ ...b, refsInfo: [{ id: 'a', missing: true }] }])
  assert.deepEqual(await collect(dir), [{ ...b, refsInfo: [{ id: 'a', missing: true }] }])
  assert.throws(() => exp.markRecalled(dir, 'a'), { code: 'EXPERIENCE_NOT_FOUND' })
})

test('旧键歧义组按键和候选排序，封存一个候选后隐藏整组及写入歧义', t => {
  const dir = memory(t, ['d', 'b', 'c', 'a'].map(id => ({
    ...row(id, '萤舟' + id), formerId: 'ac'.includes(id) ? 'north' : 'south'
  })))
  const at = '2024-03-02T00:00:00.000Z'
  writeLines(dir, 'recall-events.jsonl', [{ id: 'south', at }, { id: 'north', at }, { id: 'south', at }])
  writeLines(dir, 'later-events.jsonl', [{ id: 'north', at, thought: '加一支桨' }])
  const groups = [
    { id: 'north', candidates: ['a', 'c'], later: 1, recalls: 1 },
    { id: 'south', candidates: ['b', 'd'], later: 0, recalls: 2 }
  ]
  assert.deepEqual(exp.pendingLegacyEvents(dir), groups)
  const revise = () => exp.reviseExperience(dir, { id: 'north', thought: '挂帆' })
  assert.equal(revise().code, 'EXPERIENCE_AMBIGUOUS')
  assert.equal(exp.setSealed(dir, { id: 'c' }).ok, true)
  assert.equal(revise().code, 'EXPERIENCE_NOT_FOUND')
  assert.deepEqual(exp.pendingLegacyEvents(dir), [groups[1]])
  assert.deepEqual(exp.pendingLegacyEvents(dir, full), groups)
  assert.equal(exp.currentView(dir, 'north', full), null)
})

test('遍历中追加经历时旧迭代器正常结束，新分页能续读追加行', async t => {
  const first = row('a', '灰帆')
  const dir = memory(t, [first])
  const it = exp.iterate(dir)
  assert.deepEqual(await it.next(), { done: false, value: first })
  const added = exp.addExperience(dir, { text: '新帆' })
  // 已修：声明与快照语义一致，同一文件追加的经历留到下一次读取。
  assert.deepEqual(await it.next(), { done: true, value: undefined })
  assert.deepEqual(await exp.page(dir, { after: first.id }), { rows: [added], total: 2, next: null, hasMore: false })
})

test('遍历首条后封存下一条，旧迭代器报 MEMORY_CHANGED，新迭代器只给可见行', async t => {
  const first = row('a', '灰帆')
  const dir = memory(t, [first, row('b', '紫帆')])
  const it = exp.iterate(dir)
  assert.deepEqual(await it.next(), { done: false, value: first })
  assert.equal(exp.setSealed(dir, { id: 'b' }).ok, true)
  await assert.rejects(it.next(), { code: 'MEMORY_CHANGED' })
  assert.deepEqual(await collect(dir), [first])
})
