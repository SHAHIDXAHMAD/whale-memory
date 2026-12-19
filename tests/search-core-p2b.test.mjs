import assert from 'node:assert/strict'
import test from 'node:test'
import { rankAll, searchRows } from '../packages/core/lib/search-core.js'

const cp = text => [...text].length
const row = (id, text, state = {}) => ({ id, source: 'test', then: { text, state } })
const user = (id, episode, turn, text) => row(id, text, { episode, speaker: 'user', turn })
const bot = (id, episode, turn, text) => row(id, text, { episode, speaker: 'assistant', turn })
const shown = (result, episode) => {
  const item = result.items.find(value => value.episode === episode)
  return item ? item.records.map(record => record.id + (record.truncated ? '~' : '')) : []
}
const omitted = (result, episode) => result.items.find(value => value.episode === episode)?.omitted ?? null
const order = (rows, query) => {
  const rank = rankAll(rows, query)
  return rank.ranking.map(index => rank.groups[index].episode)
}

test('p2b packing 参数：默认是 v2；显式 v2 跟默认完全相同；非法值报参数错', () => {
  const rows = [user('q', 'e', 't000', 'cat ' + '问'.repeat(30)), bot('a', 'e', 't001', '答'.repeat(3000))]
  for (const maxChars of [2000, 4000, null]) {
    assert.deepEqual(searchRows(rows, 'cat', { maxChars, packing: 'v2' }), searchRows(rows, 'cat', { maxChars }))
  }
  for (const packing of ['', 'V2', 'top1', null, 1, {}]) {
    assert.throws(() => searchRows(rows, 'cat', { packing }), error => error.code === 'SEARCH_ARG_INVALID')
  }
})

test('p2b top1whole：头组整组先装齐，v2 会把预算先给第二组的长回复', () => {
  const rows = [
    user('e1u0', 'e1', 't000', 'cat cat'),
    bot('e1a0', 'e1', 't001', 'x'.repeat(500)),
    user('e1u1', 'e1', 't002', 'dog ' + 'y'.repeat(400)),
    bot('e1a1', 'e1', 't003', 'z'.repeat(400)),
    user('e2u0', 'e2', 't000', 'cat ' + 'w'.repeat(100)),
    bot('e2a0', 'e2', 't001', 'v'.repeat(6000))
  ]
  assert.deepEqual(order(rows, 'cat'), ['e1', 'e2'])
  const v2 = searchRows(rows, 'cat', { maxChars: 4000, packing: 'v2' })
  const whole = searchRows(rows, 'cat', { maxChars: 4000, packing: 'top1whole' })
  assert.deepEqual(shown(v2, 'e1'), ['e1u0', 'e1a0'])
  assert.deepEqual(omitted(v2, 'e1'), ['e1u1', 'e1a1'])
  assert.deepEqual(shown(whole, 'e1'), ['e1u0', 'e1a0', 'e1u1', 'e1a1'])
  assert.deepEqual(omitted(whole, 'e1'), [])
  assert.deepEqual(shown(whole, 'e2'), ['e2u0', 'e2a0~'])
  for (const result of [v2, whole]) {
    assert.ok(cp(result.text) <= 4000)
    assert.equal(result.status, 'partial')
  }
})

test('p2b top1whole：头组里装不下的问整个跳过（连同它的答），后面的单位接着装', () => {
  const rows = [
    user('u0', 'e1', 't000', 'cat cat'),
    bot('a0', 'e1', 't001', 'x'.repeat(100)),
    user('u1', 'e1', 't002', 'dog ' + 'y'.repeat(5000)),
    bot('a1', 'e1', 't003', 'z'.repeat(100)),
    user('u2', 'e1', 't004', 'bird ' + 'q'.repeat(100)),
    bot('a2', 'e1', 't005', 'r'.repeat(100)),
    user('f0', 'e2', 't000', 'cat dog bird fish ant bee owl ' + 'w'.repeat(50)),
    bot('g0', 'e2', 't001', 'v'.repeat(6000))
  ]
  assert.deepEqual(order(rows, 'cat'), ['e1', 'e2'])
  const result = searchRows(rows, 'cat', { maxChars: 2500, packing: 'top1whole' })
  assert.deepEqual(shown(result, 'e1'), ['u0', 'a0', 'u2', 'a2'])
  assert.deepEqual(omitted(result, 'e1'), ['u1', 'a1'])
  assert.deepEqual(shown(result, 'e2'), ['f0', 'g0~'])
  assert.ok(cp(result.text) <= 2500)
})

test('p2b top1whole：用户轮先补其余组没命中的问，再给命中的问配回复', () => {
  const rows = [
    user('h0', 'e1', 't000', 'cat cat'),
    user('u0', 'e2', 't000', 'cat ' + 'w'.repeat(50)),
    bot('a0', 'e2', 't001', 'x'.repeat(3000)),
    user('u1', 'e2', 't002', 'dog ' + 'y'.repeat(500))
  ]
  assert.deepEqual(order(rows, 'cat'), ['e1', 'e2'])
  const v2 = searchRows(rows, 'cat', { maxChars: 2600, packing: 'v2' })
  const whole = searchRows(rows, 'cat', { maxChars: 2600, packing: 'top1whole' })
  assert.deepEqual(shown(v2, 'e2'), ['u0', 'a0~'])
  assert.deepEqual(omitted(v2, 'e2'), ['u1'])
  assert.deepEqual(shown(whole, 'e2'), ['u0', 'a0~', 'u1'])
  assert.deepEqual(omitted(whole, 'e2'), [])
  for (const result of [v2, whole]) assert.ok(cp(result.text) <= 2600)
})

test('p2b top1whole：用户轮不碰答；第二轮只给第一轮交出的问配回复（不看用户轮补进来的问）', () => {
  const answersUntouched = [
    user('h0', 'e1', 't000', 'cat cat'),
    user('u1', 'e2', 't000', 'dog ' + 'y'.repeat(1200)),
    bot('a1', 'e2', 't001', 'z'.repeat(1200)),
    user('u0', 'e2', 't002', 'cat ' + 'w'.repeat(50)),
    bot('a0', 'e2', 't003', 'x'.repeat(1200))
  ]
  assert.deepEqual(order(answersUntouched, 'cat'), ['e1', 'e2'])
  const first = searchRows(answersUntouched, 'cat', { maxChars: 3000, packing: 'top1whole' })
  assert.deepEqual(shown(first, 'e2'), ['u1', 'u0', 'a0'])
  assert.deepEqual(omitted(first, 'e2'), ['a1'])

  const snapshot = [
    user('h0', 'e1', 't000', 'cat cat'),
    user('u1', 'e2', 't000', 'dog ' + 'y'.repeat(100)),
    bot('a1', 'e2', 't001', 'z'.repeat(3000)),
    user('u0', 'e2', 't002', 'cat ' + 'w'.repeat(50)),
    bot('a0', 'e2', 't003', 'x'.repeat(3000))
  ]
  assert.deepEqual(order(snapshot, 'cat'), ['e1', 'e2'])
  const second = searchRows(snapshot, 'cat', { maxChars: 3000, packing: 'top1whole' })
  assert.deepEqual(shown(second, 'e2'), ['u1', 'u0', 'a0~'])
  assert.deepEqual(omitted(second, 'e2'), ['a1'])
  assert.ok(cp(second.text) <= 3000)
})

test('p2b 字数不限时两种装法完全相同', () => {
  const rows = [
    user('u0', 'e1', 't000', 'cat cat'), bot('a0', 'e1', 't001', 'x'.repeat(5000)),
    bot('o0', 'e2', 't000', '开头的回复'), user('u1', 'e2', 't001', 'cat ' + 'y'.repeat(3000)),
    row('legacy', 'cat 旧记录', { episode: 'e3' })
  ]
  assert.deepEqual(searchRows(rows, 'cat', { maxChars: null, packing: 'top1whole' }),
    searchRows(rows, 'cat', { maxChars: null, packing: 'v2' }))
})

function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

test('p2b 随机用例：两种装法都守预算、不重复交、省略和交出的拼起来正好是整组、结果稳定', () => {
  const random = mulberry32(20261219)
  const pick = list => list[Math.floor(random() * list.length)]
  for (let caseIndex = 0; caseIndex < 80; caseIndex++) {
    const rows = []
    const episodes = 2 + Math.floor(random() * 4)
    for (let e = 0; e < episodes; e++) {
      const turns = 1 + Math.floor(random() * 6)
      const style = pick(['user-first', 'assistant-first', 'legacy', 'mixed'])
      for (let t = 0; t < turns; t++) {
        const id = `c${caseIndex}e${e}t${t}`
        const length = 10 + Math.floor(random() * 1500)
        const body = (random() < 0.4 ? 'cat ' : 'dog ') + pick(['a', '中', 'é', '😀']).repeat(length)
        let speaker = (t % 2 === 0) === (style !== 'assistant-first') ? 'user' : 'assistant'
        if (style === 'legacy' || (style === 'mixed' && random() < 0.3)) speaker = null
        const state = { episode: `ep${e}` }
        if (speaker) Object.assign(state, { speaker, turn: 't' + String(t).padStart(3, '0') })
        rows.push(row(id, body, state))
      }
    }
    const maxChars = pick([2000, 3000, 5000, 8000])
    const idsOf = episode => rows.filter(value => value.then.state.episode === episode).map(value => value.id)
    for (const packing of ['v2', 'top1whole']) {
      const result = searchRows(rows, 'cat', { maxChars, packing, limit: 3 })
      assert.deepEqual(searchRows(rows, 'cat', { maxChars, packing, limit: 3 }), result)
      assert.ok(cp(result.text) <= maxChars, `case ${caseIndex} ${packing} 超预算`)
      const seen = new Set()
      for (const item of result.items) {
        const ids = item.records.map(record => record.id)
        for (const id of ids) {
          assert.equal(seen.has(id), false)
          seen.add(id)
        }
        assert.deepEqual([...ids, ...item.omitted].sort(), idsOf(item.episode).sort())
      }
      if (result.status === 'ok') {
        assert.equal(result.moreGroups, 0)
        for (const item of result.items) {
          assert.deepEqual(item.omitted, [])
          assert.equal(item.records.some(record => record.truncated), false)
        }
      }
    }
    assert.deepEqual(searchRows(rows, 'cat', { maxChars: null, packing: 'top1whole', limit: 3 }),
      searchRows(rows, 'cat', { maxChars: null, packing: 'v2', limit: 3 }))
  }
})
