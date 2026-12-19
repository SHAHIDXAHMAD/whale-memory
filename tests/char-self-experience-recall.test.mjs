import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { selfExperience as exp } from '../packages/core/index.js'
import { memory, row } from './_char-self-experience.mjs'

const ids = rows => rows.map(r => r.id)
const full = { includeSealed: true, reason: '核对虚构航图' }

test('字面排序先看权重与长度，同分按时间再按文件顺序，最后截断', t => {
  const dir = memory(t, [
    { ...row('minor', '云帆', '2024-03-05'), weight: 'minor' },
    row('old', '云帆'), row('z', '云帆', '2024-03-02'), row('a', '云帆', '2024-03-02'),
    row('long', '云帆' + '风'.repeat(30), '2024-03-04'),
    { ...row('important', '云帆出港'), weight: 'important' }
  ])
  const hits = exp.recall(dir, '云帆', { limit: 10 })
  assert.deepEqual(ids(hits), ['important', 'z', 'a', 'old', 'minor', 'long'])
  assert.deepEqual(exp.recall(dir, '云帆'), hits.slice(0, 3))
  assert.deepEqual(exp.recall(dir, '云帆', { limit: 10, ranker: null }), hits)
  assert.deepEqual(exp.recall(dir, '云帆', { limit: 0 }), [])
  assert.deepEqual(exp.recallForContext(dir, '云帆', { max: 2 }), hits.slice(0, 2).map(raw => ({
    id: raw.id, day: raw.day, text: raw.then.text, thought: '', weight: raw.weight, raw
  })))
  assert.deepEqual(exp.loadAll(dir).map(r => r.recalls), Array(6).fill(undefined))
})

test('负的 limit 和 max 会报错', t => {
  const dir = memory(t, ['a', 'b', 'c'].map(id => row(id, '星锚')))
  // 已修：负上限不再沿用 slice 的倒数截断语义。
  assert.throws(() => exp.recall(dir, '星锚', { limit: -1 }), RangeError)
  assert.throws(() => exp.recallForContext(dir, '星锚', { max: -1 }), RangeError)
})

test('空串字面召回按时间倒序，空白和其他排序器不返回最近记录', t => {
  const older = { ...row('old', '单桅'), weight: 'important' }
  const newer = row('new', '双桅', '2024-03-02')
  const dir = memory(t, [older, newer])
  assert.deepEqual(exp.recall(dir, ''), [newer, older].map(r => ({ ...r, matchedIn: [], matchedLater: [] })))
  assert.deepEqual(exp.recall(dir, '   '), [])
  for (const ranker of ['hybrid', 'verified', 'embed']) {
    assert.deepEqual(exp.recall(dir, '', { ranker }), [])
  }
  assert.deepEqual(ids(exp.recallForContext(dir, '')), ['new'])
})

test('跨字段命中只列匹配的后记，场景、未完事项和后记理由不参与', t => {
  const note = { at: '2024-03-02T00:00:00.000Z', thought: '漂过浅滩', feeling: ['澄明'], reason: '萤火' }
  const entry = {
    ...row('sail', '浮光', undefined, {
      scene: '松林', unfinished: '望星', feeling: ['欣喜'], quote: { text: '夜航', source: '星图' }
    }),
    later: [note, { at: '2024-03-03T00:00:00.000Z', thought: '停泊' }]
  }
  const dir = memory(t, [entry])
  const expected = [{ ...entry, matchedIn: ['then', 'quote', 'later'], matchedLater: [note] }]
  const opts = { context: ['欣喜', '', '星图'] }
  assert.deepEqual(exp.recall(dir, '澄明', opts), expected)
  assert.deepEqual(exp.recall(dir, '澄明', opts), expected)
  for (const query of ['松林', '望星', '萤火']) assert.deepEqual(exp.recall(dir, query), [])
  assert.deepEqual(exp.recall(dir, '澄明', { asOf: entry.at }), [])
  assert.equal(exp.recall(dir, '澄明', { ...opts, mark: true })[0].recalls, 1)
  const event = JSON.parse(fs.readFileSync(path.join(dir, 'recall-events.jsonl'), 'utf8'))
  assert.deepEqual(event, { id: 'sail', at: exp.currentView(dir, 'sail').lastRecalledAt, query: '欣喜 星图 澄明', chatKey: '' })
})

test('重复 id 同时命中，回执与回读都只在首行记一次', t => {
  const dir = memory(t, [row('echo', '潮音甲'), row('echo', '潮音乙')])
  // 已修：一次召回按身份记一次，事件只挂在文件里的首行。
  const hits = exp.recall(dir, '潮音', { mark: true })
  assert.deepEqual(hits.map(r => [r.then.text, r.recalls]), [['潮音甲', 1], ['潮音乙', undefined]])
  assert.deepEqual(exp.loadAll(dir).map(r => [r.then.text, r.recalls]), [['潮音甲', 1], ['潮音乙', undefined]])
})

test('全量召回标记遇到封存行抛错，整批不计数', t => {
  const dir = memory(t, [row('open', '灯船甲'), row('closed', '灯船乙'), row('tail', '灯船丙')])
  assert.equal(exp.setSealed(dir, { id: 'closed' }).ok, true)
  assert.deepEqual(ids(exp.recall(dir, '灯船')), ['open', 'tail'])
  assert.deepEqual(ids(exp.recall(dir, '灯船', full)), ['open', 'closed', 'tail'])
  // 已修：在同一把写锁里核完所有命中，再写第一笔想起事件。
  assert.throws(() => exp.recall(dir, '灯船', { ...full, mark: true }), { code: 'EXPERIENCE_NOT_FOUND' })
  assert.deepEqual(exp.loadAll(dir, full).map(r => r.recalls), [undefined, undefined, undefined])
})

test('召回选项冲突先于查询命中，错误不写想起事件', t => {
  const dir = memory(t, [row('a', '风筝')])
  const recall = opts => exp.recall(dir, '风筝', opts)
  assert.throws(() => recall({ asOf: '2024-03-02', mark: true }), /mark and asOf/)
  assert.throws(() => recall({ ranker: 'verified', includeSealed: true }), { code: 'SEALED_REASON_REQUIRED' })
  assert.throws(() => recall({ ranker: 'verified', ...full }), /does not support includeSealed/)
  assert.throws(() => recall({ ranker: 'verified', graphExpand: true }), /graphExpand/)
  assert.equal(exp.currentView(dir, 'a').recalls, undefined)
})

test('英文两段渲染只展示最近三条反向引用，最近后记命中也只出现一次', () => {
  const first = { at: '2024-03-02T10:00:00.000Z', thought: '启程', feeling: ['轻松'] }
  const last = { at: '2024-03-04T10:00:00.000Z', thought: '抵达' }
  const entry = {
    ...row('a', '折纸船'), at: new Date(2024, 2, 1, 12, 34).toISOString(),
    viewAsOf: new Date(2024, 2, 5, 23, 59, 59, 999).toISOString(),
    later: [first, { at: '2024-03-03T10:00:00.000Z', thought: '远航' }, last],
    matchedLater: [first, { ...last }],
    citedBy: ['甲', '乙', '丙', '丁'].map(text => ({ id: text, day: '2024-03-05', text }))
  }
  const expected = [
    '[Then]', '- When: 2024-03-01 12:34', '- What I wrote: 折纸船', '',
    '[As of 2024-03-05]', '- This is how it looked as of 2024-03-05; later notes and choices are not shown',
    '- You have recalled this 0 times', '- Recalled this time because of a later note: 启程 (2024-03-02)',
    '- Most recent look back: 抵达 (2024-03-04)', '- (You looked back 3 times in all; the other 1 are in `read`)',
    '- How it felt when recalled later: 轻松 (2024-03-02)',
    '- Later, 4 look-backs mentioned it: 2024-03-05 "乙"; 2024-03-05 "丙"; 2024-03-05 "丁"; …', '',
    'That is everything left from that day; what was not written down, I do not remember.'
  ].join('\n')
  assert.equal(exp.renderTwoPart(entry, { lang: 'en' }), expected)
  assert.equal(exp.renderTwoPart(entry, { lang: 'en', now: new Date(0) }), expected)
})

test('节选从 80 起，刚好等长不标节选，封存行和全量开关都禁止节选', () => {
  const entry = row('a', '云'.repeat(80))
  const excerpt = { query: '云海', maxChars: 80 }
  const render = value => exp.renderTwoPart(value, { excerpt })
  assert.equal(exp.renderTwoPart(null), '')
  assert.throws(() => exp.renderTwoPart(entry, { excerpt: { ...excerpt, maxChars: 79 } }), RangeError)
  assert.match(render(entry), /以上是那天留下的全部/)
  const longer = row('b', '云'.repeat(81))
  assert.match(render(longer), /节选，全文 81 字/)
  assert.match(render(longer), /这是节选；没列出的部分可以按 id 翻全文。$/)
  const sealed = { ...entry, sealed: { at: entry.at, day: entry.day, note: '避风' } }
  assert.equal(exp.renderTwoPart(sealed), '')
  assert.match(exp.renderTwoPart(sealed, { includeSealed: true }), /这件事你封存了/)
  assert.throws(() => render(sealed), /cannot be excerpted/)
  assert.throws(() => exp.renderTwoPart(entry, { includeSealed: true, excerpt }), /cannot be excerpted/)
})
