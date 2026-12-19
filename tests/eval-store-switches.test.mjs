import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { writeQuestionStore } from '../tools/eval-longmemeval.mjs'
import { writeConversationStore } from '../tools/eval-locomo.mjs'
import { buildCorpus } from '../tools/lib/longmemeval-corpus.mjs'
import { safeRemove, tmpDir } from './_safety.mjs'

const question = { question_id: 'invented-switches' }
const longDocs = () => [
  { id: 'empty', date: '2024/02/29 (Thu) 12:05', text: '', userTurns: [] },
  { id: 'written', date: '2024/03/01 (Fri) 23:07', text: 'cat', userTurns: [{ content: 'cat' }] },
  { id: 'split', date: '2024/03/02 (Sat) 01:02', text: '长会话', userTurns: [{ content: '蓝'.repeat(2000) + ' 尾' }] }
]
const locomoDocs = () => [
  { id: 'session_1', number: 1, date: '12:05 am on 29 February, 2024', text: 'cat', userTurns: [{ content: 'cat' }] },
  { id: 'session_7', number: 7, date: '12:05 pm on 1 March, 2024', text: 'dog', userTurns: [{ content: 'dog' }] }
]
const readRows = store => fs.readFileSync(path.join(store.memoryDir, 'self-experience.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)

test('LongMemEval 写库开关：四种组合、UTC 日期和空会话占号', t => {
  for (const isoDates of [false, true]) for (const episode of [false, true]) {
    const dir = tmpDir(`whale-long-switch-${isoDates}-${episode}-`)
    t.after(() => safeRemove(dir))
    const store = writeQuestionStore(question, longDocs(), dir, { isoDates, episode })
    const rows = readRows(store)
    assert.equal(rows.length, 3, '两个实际写入的会话，其中一个拆成两条经历')
    assert.equal(rows[0].then.state.at, isoDates ? '2024-03-01T23:07:00Z' : '2024/03/01 (Fri) 23:07')
    assert.deepEqual(rows.map(row => row.then.state.episode), episode ? ['s001', 's002', 's002'] : [undefined, undefined, undefined],
      '空会话 s000 不写也占号，分片沿用 s002')
  }
})

test('LoCoMo 写库开关：四种组合、session_N 编号、12am/12pm', t => {
  for (const isoDates of [false, true]) for (const episode of [false, true]) {
    const dir = tmpDir(`whale-locomo-switch-${isoDates}-${episode}-`)
    t.after(() => safeRemove(dir))
    const store = writeConversationStore(locomoDocs(), dir, { isoDates, episode, label: 'conversation 3' })
    const rows = readRows(store)
    assert.deepEqual(rows.map(row => row.then.state.at), isoDates
      ? ['2024-02-29T00:05:00Z', '2024-03-01T12:05:00Z']
      : ['12:05 am on 29 February, 2024', '12:05 pm on 1 March, 2024'])
    assert.deepEqual(rows.map(row => row.then.state.episode), episode ? ['s001', 's007'] : [undefined, undefined])
  }
})

test('ISO 开关：完整时间原样写回，YYYY-MM-DD 转当天 UTC 零点', t => {
  const dir = tmpDir('whale-iso-common-')
  t.after(() => safeRemove(dir))
  const docs = [
    { id: 'session_1', number: 1, date: '2024-02-29', text: 'a', userTurns: [{ content: 'a' }] },
    { id: 'session_2', number: 2, date: '2024-02-29T23:59:59.120+08:00', text: 'b', userTurns: [{ content: 'b' }] },
    { id: 'session_3', number: 3, date: '1:05 pm on 2 March, 2024', text: 'c', userTurns: [{ content: 'c' }] }
  ]
  const store = writeConversationStore(docs, dir, { isoDates: true, label: 'conversation 1' })
  assert.deepEqual(readRows(store).map(row => row.then.state.at), [
    '2024-02-29T00:00:00Z', '2024-02-29T23:59:59.120+08:00', '2024-03-02T13:05:00Z'
  ])
})

test('非法日期：真实日期错误、写法认不出和完全乱码都带定位且整题不写', t => {
  const cases = [
    ['long', '2024/02/30 (Fri) 00:00'],
    ['long', '2024/02/29 (Xxx) 12:05'],
    ['long', '完全认不出的日期'],
    ['locomo', '13:00 pm on 1 January, 2024'],
    ['locomo', '1:00 pm on 1 Januari, 2024'],
    ['locomo', '1:00 pm on 1 January 2024'],
    ['locomo', '完全认不出的日期']
  ]
  for (const [index, [kind, badDate]] of cases.entries()) {
    const dir = tmpDir(`whale-invalid-date-${kind}-${index}-`)
    t.after(() => safeRemove(dir))
    const invoke = kind === 'long'
      ? () => writeQuestionStore(question, [
        { date: '2024/01/01 (Mon) 00:00', text: 'first', userTurns: [{ content: 'first' }] },
        { date: badDate, text: '', userTurns: [] }
      ], dir, { isoDates: true })
      : () => writeConversationStore([
        { id: 'session_1', number: 1, date: '12:00 am on 1 January, 2024', text: 'first', userTurns: [{ content: 'first' }] },
        { id: 'session_2', number: 2, date: badDate, text: '', userTurns: [] }
      ], dir, { isoDates: true, label: 'conversation 3' })
    assert.throws(invoke, kind === 'long'
      ? /invented-switches.*会话下标 1/
      : /conversation 3.*会话下标 1/)
    assert.equal(fs.existsSync(path.join(dir, 'memory', 'self-experience.jsonl')), false)
  }
})

test('LongMemEval 原始日期：buildCorpus 的字符串转换不能掩盖数组类型', t => {
  const raw = {
    question_id: 'invented-raw-date', haystack_session_ids: ['first', 'second'],
    haystack_dates: ['2024-02-29', ['2024-02-29']],
    haystack_sessions: [[{ role: 'user', content: 'first' }], []]
  }
  const docs = buildCorpus(raw).docs
  assert.equal(docs[1].date, '2024-02-29', '先确认上游确实把数组转成了合法字符串')
  const dir = tmpDir('whale-long-raw-date-')
  t.after(() => safeRemove(dir))
  assert.throws(() => writeQuestionStore(raw, docs, dir, { isoDates: true }), /invented-raw-date.*会话下标 1/)
  assert.equal(fs.existsSync(path.join(dir, 'memory', 'self-experience.jsonl')), false)
  const legacyDir = tmpDir('whale-long-raw-date-legacy-')
  t.after(() => safeRemove(legacyDir))
  const store = writeQuestionStore(raw, docs, legacyDir)
  assert.equal(store.experiences, 1, '不开开关仍保留旧转换和写入行为')
})

test('episode 开启时预验所有编号：0–999 之外和取不到编号都不写入', t => {
  const longDir = tmpDir('whale-long-episode-range-')
  t.after(() => safeRemove(longDir))
  const longInput = Array.from({ length: 1001 }, (_, i) => ({
    date: '2024-01-01', text: i === 0 ? 'first' : '', userTurns: i === 0 ? [{ content: 'first' }] : []
  }))
  assert.throws(() => writeQuestionStore(question, longInput, longDir, { episode: true }),
    /invented-switches.*会话下标 1000.*编号无效/)
  assert.equal(fs.existsSync(path.join(longDir, 'memory', 'self-experience.jsonl')), false)

  for (const [index, number] of [1000, NaN, 'bad'].entries()) {
    const dir = tmpDir(`whale-locomo-episode-${index}-`)
    t.after(() => safeRemove(dir))
    const docs = [
      { id: 'session_1', number: 1, date: '2024-01-01', text: 'first', userTurns: [{ content: 'first' }] },
      { id: 'session_bad', number, date: '2024-01-02', text: '', userTurns: [] }
    ]
    assert.throws(() => writeConversationStore(docs, dir, { episode: true, label: 'conversation 9' }),
      /conversation 9.*会话下标 1.*编号无效/)
    assert.equal(fs.existsSync(path.join(dir, 'memory', 'self-experience.jsonl')), false)
  }
})

test('开关全关：新版两种调用都与 cd0b406 旧版夹具逐字节相同', t => {
  const originalRandom = Math.random
  const sequence = [0.123456789, 0.234567891, 0.345678912, 0.456789123, 0.567891234, 0.678912345]
  let randomIndex = 0
  Math.random = () => sequence[randomIndex++ % sequence.length]
  try {
    for (const kind of ['long', 'locomo']) {
      const firstDir = tmpDir(`whale-default-${kind}-a-`)
      const secondDir = tmpDir(`whale-default-${kind}-b-`)
      t.after(() => safeRemove(firstDir))
      t.after(() => safeRemove(secondDir))
      randomIndex = 0
      const first = kind === 'long'
        ? writeQuestionStore(question, longDocs(), firstDir)
        : writeConversationStore(locomoDocs(), firstDir)
      randomIndex = 0
      const second = kind === 'long'
        ? writeQuestionStore(question, longDocs(), secondDir, { isoDates: false, episode: false })
        : writeConversationStore(locomoDocs(), secondDir, { isoDates: false, episode: false })
      const file = path.join('memory', 'self-experience.jsonl')
      const expected = fs.readFileSync(new URL(`./fixtures/eval-store-default-${kind === 'long' ? 'longmemeval' : 'locomo'}.jsonl.txt`, import.meta.url))
      const firstBytes = fs.readFileSync(path.join(firstDir, file))
      const secondBytes = fs.readFileSync(path.join(secondDir, file))
      assert.deepEqual(firstBytes, expected, `${kind} 省略 opts 与旧版不同`)
      assert.deepEqual(secondBytes, expected, `${kind} 显式 false 与旧版不同`)
      assert.deepEqual(firstBytes, secondBytes)
      assert.deepEqual([...first.idToDoc.keys()], [...second.idToDoc.keys()])
    }
  } finally {
    Math.random = originalRandom
  }
})
