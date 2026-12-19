import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { writeQuestionStore } from '../tools/eval-longmemeval.mjs'
import { buildCorpus } from '../tools/lib/longmemeval-corpus.mjs'
import { safeRemove, tmpDir } from './_safety.mjs'

const dates = ['2024-02-29', '2024-03-01T01:02:03+08:00']
const readRows = store => {
  const file = path.join(store.memoryDir, 'self-experience.jsonl')
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
}
const makeQuestion = sessions => ({
  question_id: 'invented-a2-both',
  question: '测试',
  question_type: 'single-session-user',
  haystack_session_ids: sessions.map((_, i) => `session-${i}`),
  haystack_dates: sessions.map((_, i) => dates[i] || '2024-03-02'),
  haystack_sessions: sessions
})

function writeBoth(t, raw) {
  const dir = tmpDir('whale-a2-both-')
  t.after(() => safeRemove(dir))
  const store = writeQuestionStore(raw, buildCorpus(raw).docs, dir, { turns: 'both', episode: true, isoDates: true })
  return { store, rows: readRows(store) }
}

test('LongMemEval both：逐轮写双方、整轮截想象、空轮占号且会话链不断', t => {
  const raw = makeQuestion([
    [
      { role: 'assistant', content: '开头没有问' },
      { role: 'user', content: '蓝'.repeat(2000) + ' 尾' },
      { role: 'assistant', content: '回答一' },
      { role: 'user', content: '' },
      { role: 'assistant', content: '空 user 后的回答' },
      { role: 'user', content: '  ' },
      { role: 'assistant', content: null },
      { role: 'assistant', content: '前'.repeat(1999) + '（想象）不能落库' }
    ],
    [
      { role: 'user', content: '另一段会话' },
      { role: 'assistant', content: '另一段回答' }
    ]
  ])
  const { store, rows } = writeBoth(t, raw)
  assert.deepEqual(rows.map(row => [row.then.state.speaker, row.then.state.turn]), [
    ['assistant', 't000'],
    ['user', 't001'], ['user', 't001'],
    ['assistant', 't002'],
    ['assistant', 't004'],
    ['assistant', 't007'],
    ['user', 't000'], ['assistant', 't001']
  ])
  assert.equal(rows[1].then.text.length, 2000)
  assert.equal(rows[2].then.text, ' 尾')
  assert.equal(rows[5].then.text, '前'.repeat(1999))
  assert.ok(rows.every(row => !row.then.text.includes('想象') && !row.then.text.includes('不能落库')))
  assert.deepEqual(rows.map(row => row.then.state.episode), [
    ...Array(6).fill('s000'), ...Array(2).fill('s001')
  ])
  assert.deepEqual(rows.map(row => row.then.state.at), [
    ...Array(6).fill('2024-02-29T00:00:00Z'), ...Array(2).fill('2024-03-01T01:02:03+08:00')
  ])
  assert.equal(store.experiences, rows.length)
  assert.deepEqual([...store.idToDoc.values()], [0, 0, 0, 0, 0, 0, 1, 1])

  const seen = new Set()
  for (const [index, row] of rows.entries()) {
    const refs = row.then.refs || []
    if (index === 0 || row.then.state.episode !== rows[index - 1].then.state.episode) {
      assert.deepEqual(refs, [], '每段会话第一条没有引用')
    } else {
      assert.deepEqual(refs, [rows[index - 1].id], '恰好引用同会话前一条实际写入经历')
    }
    assert.ok(!seen.has(row.id), '沿前向引用走不会遇到环')
    seen.add(row.id)
  }
})

test('LongMemEval turns：默认/user 不变，both 必须配 episode，非法参数不写库', t => {
  const raw = makeQuestion([[
    { role: 'user', content: '用户正文' },
    { role: 'assistant', content: '助手正文' }
  ]])
  for (const options of [{}, { turns: 'user' }, { turns: 'user', episode: true }]) {
    const dir = tmpDir('whale-a2-user-')
    t.after(() => safeRemove(dir))
    const store = writeQuestionStore(raw, buildCorpus(raw).docs, dir, options)
    const rows = readRows(store)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].then.text, '用户正文')
    assert.equal(rows[0].then.state.speaker, undefined)
    assert.equal(rows[0].then.state.turn, undefined)
    assert.equal(rows[0].then.refs, undefined)
  }
  for (const [index, options] of [
    { turns: 'both' }, { turns: 'both', episode: false }, { turns: 'both', episode: 1 },
    { turns: 'assistant', episode: true }, { turns: null, episode: true }
  ].entries()) {
    const dir = tmpDir(`whale-a2-invalid-turns-${index}-`)
    t.after(() => safeRemove(dir))
    assert.throws(() => writeQuestionStore(raw, buildCorpus(raw).docs, dir, options))
    assert.equal(fs.existsSync(path.join(dir, 'memory', 'self-experience.jsonl')), false)
  }
})

test('LongMemEval both：原始日期类型和全部轮号都在首条写入前校验', t => {
  const badDate = makeQuestion([
    [{ role: 'user', content: '本来能写的第一条' }],
    [{ role: 'assistant', content: '第二条' }]
  ])
  badDate.haystack_dates[1] = ['2024-03-01']
  const dateDir = tmpDir('whale-a2-bad-date-')
  t.after(() => safeRemove(dateDir))
  assert.throws(() => writeQuestionStore(badDate, buildCorpus(badDate).docs, dateDir,
    { turns: 'both', episode: true, isoDates: true }), /invented-a2-both.*会话下标 1.*日期无效/)
  assert.equal(fs.existsSync(path.join(dateDir, 'memory', 'self-experience.jsonl')), false)

  const turns = Array.from({ length: 1001 }, (_, i) => i === 0
    ? { role: 'user', content: '本来能写的第一条' }
    : { role: 'assistant', content: '' })
  const tooMany = makeQuestion([turns])
  const turnDir = tmpDir('whale-a2-too-many-turns-')
  t.after(() => safeRemove(turnDir))
  assert.throws(() => writeQuestionStore(tooMany, buildCorpus(tooMany).docs, turnDir,
    { turns: 'both', episode: true }), /invented-a2-both.*会话下标 0.*轮次下标 1000.*轮号无效/)
  assert.equal(fs.existsSync(path.join(turnDir, 'memory', 'self-experience.jsonl')), false)
})
