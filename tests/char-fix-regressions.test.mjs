import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { selfExperience as exp } from '../packages/core/index.js'
import { memory, row } from './_char-self-experience.mjs'

test('全量标记遇到封存行，重试也不改已有的想起日志', t => {
  const dir = memory(t, [row('a', '海灯甲'), row('b', '海灯乙')])
  assert.equal(exp.markRecalled(dir, 'a'), true)
  assert.equal(exp.setSealed(dir, { id: 'b' }).ok, true)
  const log = path.join(dir, 'recall-events.jsonl')
  const before = fs.readFileSync(log)
  const opts = { includeSealed: true, reason: '检查航海日志', mark: true }
  for (let i = 0; i < 2; i++) {
    assert.throws(() => exp.recall(dir, '海灯', opts), { code: 'EXPERIENCE_NOT_FOUND' })
    assert.deepEqual(fs.readFileSync(log), before)
  }
  assert.equal(exp.recall(dir, '海灯', { ...opts, limit: 1 })[0].recalls, 2)
})

test('解封使重复 id 的间距变长，旧游标不能从中间行续读', async t => {
  const dir = memory(t, [row('a', '北帆'), row('b', '渡口'), row('a', '南帆'), row('c', '远港')])
  assert.equal(exp.setSealed(dir, { id: 'b' }).ok, true)
  const { next } = await exp.page(dir, { limit: 2 })
  assert.deepEqual(next, { id: 'a', n: 2 })
  assert.equal(exp.setSealed(dir, { id: 'b', sealed: false }).ok, true)
  await assert.rejects(exp.page(dir, { after: next }), { code: 'PAGE_CURSOR_UNKNOWN' })
  await assert.rejects(exp.page(dir, { after: { id: 'a', n: 5 } }), { code: 'PAGE_CURSOR_UNKNOWN' })
  const fresh = await exp.page(dir, { limit: 3 })
  assert.deepEqual((await exp.page(dir, { after: fresh.next })).rows.map(r => r.id), ['c'])
})

test('写前检查先按实际时刻选最近的 maxCompare 条，支持带时区的乱序记录', t => {
  const newest = row('new', '星河纸船')
  const older = { ...row('old', '天边晚霞'), at: '2024-03-01T19:59:00+08:00' }
  const dir = memory(t, [newest, older])
  const result = exp.addExperienceChecked(dir, { text: newest.then.text }, {
    now: new Date(newest.at), similar: { maxCompare: 1 }
  })
  assert.equal(result.written, false)
  assert.equal(result.similar.id, newest.id)
  assert.equal(exp.loadAll(dir).length, 2)
})

test('召回上限在各排序器共用的入口校验，错误和零上限都不记想起', t => {
  const dir = memory(t, [row('a', '蓝鲸'), row('b', '蓝鲸')])
  for (const ranker of ['literal', 'hybrid', 'verified', 'embed']) {
    const ask = limit => exp.recall(dir, '蓝鲸', { ranker, limit, mark: true })
    for (const limit of [-1, 0.5, NaN, Infinity]) assert.throws(() => ask(limit), RangeError)
    assert.deepEqual(ask(0), [])
  }
  assert.deepEqual(exp.recallForContext(dir, '蓝鲸', { max: 0 }), [])
  assert.equal(fs.existsSync(path.join(dir, 'recall-events.jsonl')), false)
})

test('重复行排在首行之前或独自命中，事件仍只归文件首行', t => {
  const dir = memory(t, [row('a', '潮音甲'), row('a', '潮音乙', '2024-03-02')])
  const hits = exp.recall(dir, '潮音', { mark: true })
  assert.deepEqual(hits.map(r => [r.then.text, r.recalls]), [['潮音乙', undefined], ['潮音甲', 1]])
  assert.equal(hits[1].lastRecalledAt, exp.currentView(dir, 'a').lastRecalledAt)
  const only = exp.recall(dir, '潮音乙', { mark: true, limit: 1 })
  assert.equal(only[0].duplicateOf, 'a')
  assert.equal(only[0].recalls, undefined)
  assert.deepEqual(exp.loadAll(dir).map(r => r.recalls), [2, undefined])
  assert.equal(fs.readFileSync(path.join(dir, 'recall-events.jsonl'), 'utf8').trim().split('\n').length, 2)
})
