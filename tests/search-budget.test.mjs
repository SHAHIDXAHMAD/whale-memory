// 主动查询档 B-perf：装填时的字数账改成增量计算以后，结果跟以前逐字节相同，大库也不再是平方级。
//
// 哈希是改之前（main @ 0fe32ee，每试放一条就整段 render 再数一遍）在同一批语料上的完整返回算出来的。
// 只有有意改变 searchRows 输出的提交才可以改这几个哈希，并在提交说明里写清原因。
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

import { searchRows } from '../packages/core/lib/search-core.js'
import { budgetCases, extremeRows } from './fixtures/search-budget-corpus.mjs'

const digest = (cases) => {
  const hash = crypto.createHash('sha256')
  for (const { rows, query, options } of cases) {
    let out
    try { out = searchRows(rows, query, options) } catch (error) { out = { error: error.code || String(error) } }
    hash.update(JSON.stringify(out) + '\n')
  }
  return hash.digest('hex').slice(0, 16)
}

test('B-perf：随机中英语料、各档参数下，searchRows 的完整返回跟增量计算之前相同', () => {
  assert.equal(digest(budgetCases({ rounds: 8 })), 'ab5f72832f0a0454', '一般语料')
  // 长文本多、预算小：多走节选、组里放不下、整组放不下
  assert.equal(digest(budgetCases({ rounds: 10, hard: true })), 'b53698829d496577', '难语料')
})

test('B-perf：20 组 × 400 条的大库，maxChars 64000 也不慢，结果跟以前相同', () => {
  const rows = extremeRows()
  const cases = []
  for (const maxChars of [16000, 64000]) for (const packing of ['v2', 'top1whole']) {
    cases.push({ rows, query: '灯塔 lighthouse', options: { maxChars, limit: 20, packing } })
  }
  assert.equal(digest(cases), '893fce278ced2893')
  // 以前本机 64000 一次要约 6 秒，现在约 0.13 秒；门槛放得很宽，只防退回平方级
  const started = performance.now()
  const result = searchRows(rows, '灯塔 lighthouse', { maxChars: 64000, limit: 20 })
  const elapsed = performance.now() - started
  assert.equal(result.status, 'partial')
  assert.ok([...result.text].length <= 64000)
  assert.ok(elapsed < 2000, `64000 字一次用了 ${Math.round(elapsed)} ms`)
})
