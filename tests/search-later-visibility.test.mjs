// 附块的可见性（设计 v1.0 第八节）：金丝雀 A/B 对拍。A 库多一条「看不见的」更晚记录，B 库没有，
// 看得见的部分逐字节相同；两边查出来的完整结果（status、text、items）必须逐字节相同。
// 阳性条件：B 的结果里真的有附块；而且可见的相连记录刚好让共有词元的 df 等于 K，
// 看不见的那条如果混进 df，会把 df 推过 K、让附块消失，两边就不一样了。
import test from 'node:test'
import assert from 'node:assert/strict'

import { LATER_K } from '../packages/core/lib/search-core.js'
import { hide, iso, dayOf, pair, rec, run, tmp, writeStore } from './_memory-search-helpers.mjs'

const seal = (id, min = 0, action = 'seal') => ({ id, action, at: iso(min), day: dayOf(min), note: '' })
const tomb = (id, extra = {}) => ({ v: 1, id, at: iso(0), reason: '测试', actor: 'test', hash: '0'.repeat(64), ...extra })

// 锚点 a1（只有它含「周老师」）；其余 K-1 条可见记录含「钢琴课」，各自成组，都比 a1 晚。钢琴课的 df 刚好是 K。
const WORD = '钢琴课'
function visibleRows() {
  const rows = [rec('a1', '周老师教' + WORD, { min: 0, then: { state: { at: iso(0) } } })]
  for (let i = 1; i < LATER_K; i++) rows.push(rec('t' + i, WORD + '后话' + i, { min: 100 + i, then: { state: { at: iso(100 + i) } } }))
  return rows
}
const hiddenRow = (id, min = 300, extra = {}) => rec(id, WORD + '隐藏的后话' + id, { min, then: { state: { at: iso(min) } }, ...extra })

function compare(t, files, options = {}) {
  const { A, B } = pair(t, files)
  const a = run(A, '周老师', options)
  const b = run(B, '周老师', options)
  assert.ok(!a.error && !b.error, JSON.stringify([a.error, b.error]))
  assert.deepStrictEqual(a, b)
  assert.equal(JSON.stringify(a), JSON.stringify(b))
  assert.ok(!a.text.includes('隐藏'), '交出了隐藏记录的原文')
  assert.ok(b.items.some((item) => item.after?.length), '阳性条件：B 里要有附块')
  assert.equal(b.items.flatMap((item) => (item.after || []).map((x) => x.id)).length, 2, '最多挂两条')
  return b
}

test('可见性：封存的、跟锚点逐字相同的更晚记录，不出现，也不影响 df', (t) => {
  compare(t, { exp: [...visibleRows(), hide(hiddenRow('hs'))], seal: [hide(seal('hs'))] })
})

test('可见性：墓碑撤回的更晚记录，不出现，也不影响 df', (t) => {
  compare(t, { exp: [...visibleRows(), hide(hiddenRow('ht'))], tomb: [hide(tomb('ht'))] })
})

test('可见性：别的会话键的更晚记录（allows 返回 false），不出现，也不影响 df', (t) => {
  compare(t, { exp: [...visibleRows(), hide(hiddenRow('ho', 300, { chatKey: 'other:chat' }))] },
    { allows: (view) => view.chatKey !== 'other:chat' })
})

test('可见性：引用了封存行的回想，本身进不来，附块里也不出现', (t) => {
  compare(t, {
    exp: [...visibleRows(), hide(hiddenRow('hs', 200)),
      hide(rec('hr', '想起来了这件事', { min: 300, then: { refs: ['hs'], state: { at: iso(300) } } }))],
    seal: [hide(seal('hs', 1))]
  })
  // 引用了 a1 的可见回想：阳性对照，经引用相连进来
  const dir = writeStore(tmp(t), { exp: [rec('a1', '周老师教' + WORD, { min: 0, then: { state: { at: iso(0) } } }),
    rec('r1', '想起来了这件事', { min: 300, then: { refs: ['a1'], state: { at: iso(300) } } })] })
  const result = run(dir, '周老师')
  assert.deepEqual(result.items[0].after.map((x) => [x.id, x.via, x.linkedFrom]), [['r1', 'refs', 'a1']])
})

test('可见性：asOf 之后写下的更晚记录，不出现，也不影响 df', (t) => {
  compare(t, { exp: [...visibleRows(), hide(hiddenRow('hl', 400))] }, { asOf: iso(200) })
})

test('英文：同一个库 lang:en 不出附块；中文出附块', (t) => {
  const dir = writeStore(tmp(t), { exp: visibleRows() })
  const zh = run(dir, '周老师')
  const en = run(dir, '周老师', { lang: 'en' })
  assert.ok(zh.items.some((item) => item.after))
  assert.ok(!JSON.stringify(en).includes('"after"'))
})
