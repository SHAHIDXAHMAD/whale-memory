// 主动查询档 B 单的金丝雀（设计 v2 第八节）：每个夹具建两个库，A 带「看不见的东西」，B 不带，
// 看得见的部分原始字节和 id 完全相同；直接比完整结果（status、text、items 全部），隐藏词和公共词都查。
// 时间一律用带时区的完整写法，不受本机时区影响。数据都是虚构的。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as exp from '../packages/core/lib/self-experience.js'
import { internals as readHook } from '../packages/core/lib/consistent-read.js'
import {
  COMMON, EPISODE, HE, HZ, POSITIONS, QUERIES, hiddenRec, hide, iso, dayOf, pair, rec, run, same, tmp, writeStore
} from './_memory-search-helpers.mjs'

const seal = (id, min = 0, action = 'seal') => ({ id, action, at: iso(min), day: dayOf(min), note: '' })
const tomb = (id, extra = {}) => ({ v: 1, id, at: iso(0), reason: '测试', actor: 'test', hash: '0'.repeat(64), ...extra })
const visible = (n = 2) => Array.from({ length: n }, (_, i) => rec('v' + i, COMMON + '可见记录' + i, { min: i }))
const legacyRow = (extra = {}) => ({ at: iso(-50), text: COMMON + '旧格式 ' + HZ + ' ' + HE, thought: HZ, ...extra })

// ---------------------------------------------------------------- 1. 封存
test('1 封存：挂在当前 id 上，隐藏词在每一处都查不到', (t) => {
  for (const pos of POSITIONS) {
    same(pair(t, { exp: [hide(hiddenRec('h', { pos })), ...visible()], seal: [hide(seal('h'))] }))
  }
  same(pair(t, { exp: [...visible(), hide(hiddenRec('h'))], seal: [hide(seal('h'))] }))
})

test('1 封存：挂在强别名上（经重复行认领的旧 id）、弱别名上，整个身份都挡', (t) => {
  // R 自己没有 formerId，重复行 D 带强旧 id hOld；封存 hOld 挡住整个身份
  same(pair(t, { exp: [...visible(), hide(hiddenRec('h')), hide(hiddenRec('h', { formerId: 'hOld', min: -90 }))], seal: [hide(seal('hOld'))] }))
  // 两行共用弱旧 id wOld：封存它挡住全部候选
  same(pair(t, { exp: [hide(hiddenRec('w1', { formerId: 'wOld' })), ...visible(), hide(hiddenRec('w2', { formerId: 'wOld' }))], seal: [hide(seal('wOld'))] }))
})

test('1 封存：v1 行上带行内 sealed、没有任何事件', (t) => {
  same(pair(t, { exp: [...visible(), hide(hiddenRec('h', { sealed: true }))] }))
})

test('1 封存：asOf 之后才封存，回看也挡（封存按现在算）', (t) => {
  const asOf = iso(10)
  same(pair(t, { exp: [hide(hiddenRec('h')), ...visible()], seal: [hide(seal('h', 500))] }), { asOf })
  same(pair(t, { exp: [hide(hiddenRec('h')), ...visible()], seal: [hide(seal('h', 500))] }), { asOf: dayOf(10) + 'T23:59:59+00:00' })
})

test('1 封存：封存后又解封要恢复（阳性对照）', (t) => {
  const A = writeStore(tmp(t), { exp: [hiddenRec('h'), ...visible()], seal: [seal('h', 1), seal('h', 2, 'unseal')] })
  const B = writeStore(tmp(t), { exp: [hiddenRec('h'), ...visible()] })
  for (const q of [HZ, HE, COMMON]) assert.deepStrictEqual(run(A, q), run(B, q))
  assert.ok(run(A, HZ).text.includes(HZ), '解封后隐藏词应该回来')
})

// ---------------------------------------------------------------- 2. 墓碑撤回
test('2 撤回：墓碑的 id、ids、ambiguousIds、带 basis 的新形状都挡，出处规则连带', (t) => {
  const child = (id) => hide(rec(id, COMMON + '引用撤回的 ' + HZ, { min: 5, then: { refs: ['h'] } }))
  same(pair(t, { exp: [hide(hiddenRec('h')), ...visible(), child('c')], tomb: [hide(tomb('h'))] }))
  same(pair(t, { exp: [hide(hiddenRec('h')), ...visible(), child('c')], tomb: [hide(tomb('x', { ids: ['x', 'h'] }))] }))
  same(pair(t, { exp: [hide(hiddenRec('h')), ...visible(), child('c')], tomb: [hide(tomb('x', { ids: ['x'], ambiguousIds: ['h'] }))] }))
  same(pair(t, { exp: [hide(hiddenRec('h')), ...visible(), child('c')],
    tomb: [hide(tomb('h', { ids: ['h'], basis: { cur: 'h', curHeldBy: [], own: ['h'], shared: [] } }))] }))
})

// ---------------------------------------------------------------- 3. duplicateOf
test('3 duplicateOf：重复行自己的内容不交出', (t) => {
  same(pair(t, { exp: [rec('r', COMMON + '代表行'), hide(hiddenRec('r', { min: 3 })), ...visible()] }))
})

test('3 钉住行为：重复行带旧 id、旧 id 上有后记，后记随身份合并进代表行；asOf 切掉重复行时也一样', (t) => {
  const dir = writeStore(tmp(t), {
    exp: [rec('r', COMMON + '代表行'), rec('r', COMMON + '重复行', { min: 200, formerId: 'rOld' })],
    later: [{ id: 'rOld', at: iso(1), day: dayOf(1), thought: '旧别名上的后记 ' + HZ }]
  })
  const now = run(dir, HZ)
  assert.equal(now.status, 'ok')
  assert.deepEqual(now.items[0].records.map((r) => r.id), ['r'])
  assert.ok(now.text.includes('旧别名上的后记'))
  const cut = run(dir, HZ, { asOf: iso(100) })
  assert.equal(cut.status, 'ok', '重复行被 asOf 切掉，后记照样并进来（文档写明的行为，不是封存或撤回泄漏）')
  assert.ok(cut.text.includes('旧别名上的后记'))
})

// ---------------------------------------------------------------- 4. 引用了看不见的经历
test('4 出处：引用了看不见的经历，整条进不来', (t) => {
  const sealedSrc = () => [hide(hiddenRec('s', { min: -200 }))]
  const x = (refs, id = 'x', min = 50) => hide(hiddenRec(id, { min, then: { refs } }))
  const cases = [
    ['单引用', { exp: [...sealedSrc(), ...visible(), x(['s'])], seal: [hide(seal('s'))] }],
    ['混合引用', { exp: [...sealedSrc(), ...visible(), x(['v0', 's'])], seal: [hide(seal('s'))] }],
    ['两跳', { exp: [...sealedSrc(), ...visible(), x(['s'], 'w', 40), x(['w'])], seal: [hide(seal('s'))] }],
    ['成环', { exp: [...visible(), x(['y']), x(['x'], 'y', 51)] }],
    ['自引用', { exp: [...visible(), x(['x'])] }],
    ['缺源', { exp: [...visible(), x(['nope'])] }],
    ['源是旧格式行', { exp: [hide({ id: 'old1', ...legacyRow() }), ...visible(), x(['old1'])] }],
    ['源带旧别名', { exp: [hide(hiddenRec('s', { formerId: 'sOld', min: -200 })), ...visible(), x(['s'])] }],
    ['源没有可交付内容', { exp: [hide(rec('s', '（想象）' + HZ, { min: -200 })), ...visible(), x(['s'])] }],
    ['按旧 id 引用', { exp: [rec('r', COMMON + '代表行'), hide(hiddenRec('r', { formerId: 'rOld', min: 1 })), ...visible(), x(['rOld'])] }]
  ]
  for (const [name, files] of cases) {
    t.diagnostic(name)
    same(pair(t, files))
  }
  // 源在 asOf 之外：x 在 asOf 之前，源在 asOf 之后
  same(pair(t, { exp: [...visible(), hide(hiddenRec('s', { min: 500 })), hide(hiddenRec('x', { min: 5, then: { refs: ['s'] } }))] }), { asOf: iso(100) })
})

// ---------------------------------------------------------------- 5. 会话链
const chain = (prefix, n, { from = 0, hiddenFrom = Infinity } = {}) => Array.from({ length: n }, (_, i) => {
  const row = i >= hiddenFrom
    ? hiddenRec(prefix + i, { min: from + i, then: { refs: i ? [prefix + (i - 1)] : [] } })
    : rec(prefix + i, COMMON + '会话 ' + prefix + i, { min: from + i, then: { refs: i ? [prefix + (i - 1)] : [] } })
  return i >= hiddenFrom ? hide(row) : row
})

test('5 会话链：封存第 k 条，它和它后面的都看不见，前面的照旧，别的会话不受影响', (t) => {
  same(pair(t, { exp: [...chain('c', 5, { hiddenFrom: 2 }), ...chain('d', 3, { from: 20 })], seal: [hide(seal('c2'))] }))
})

test('5 会话链：多片回复封存第一片，后面的片都看不见', (t) => {
  const parts = ['a', 'b', 'c'].map((p, i) => hide(hiddenRec('c2' + p, { min: 10 + i, then: { refs: [i ? 'c2' + ['a', 'b'][i - 1] : 'c1'] } })))
  same(pair(t, { exp: [...chain('c', 2), ...parts, ...chain('d', 2, { from: 30 })], seal: [hide(seal('c2a'))] }))
})

test('5 会话链：撤回第 k 条，跟封存一样', (t) => {
  same(pair(t, { exp: [...chain('c', 5, { hiddenFrom: 2 }), ...chain('d', 3, { from: 20 })], tomb: [hide(tomb('c2'))] }))
})

test('5 不保证（钉住）：更早那条上后来追加的后记，会话链挡不住', (t) => {
  const dir = writeStore(tmp(t), {
    exp: chain('c', 4),
    seal: [seal('c2')],
    later: [{ id: 'c1', at: iso(30), day: dayOf(30), thought: '后来又说起 ' + HZ }]
  })
  const r = run(dir, HZ)
  assert.equal(r.status, 'ok', '照文档：更早经历上后来追加的后记不在保证之内')
  assert.deepEqual(r.items.flatMap((i) => i.records.map((x) => x.id)), ['c0', 'c1'])
})

// ---------------------------------------------------------------- 6. 想象标签
test('6 想象标签：标签后面的隐藏词查不到，也不出现在 text 里', (t) => {
  const A = writeStore(tmp(t), { exp: [rec('i', COMMON + '真的（想象）' + HZ + ' ' + HE, { then: { thought: '想法（imagined）' + HZ } }), ...visible()] })
  const B = writeStore(tmp(t), { exp: [rec('i', COMMON + '真的', { then: { thought: '想法' } }), ...visible()] })
  same({ A, B })
})

test('6 想象标签：整条都是想象的行进不来，引用它的也进不来', (t) => {
  same(pair(t, { exp: [hide(rec('i', '（想象）' + COMMON + HZ + ' ' + HE)), ...visible(), hide(hiddenRec('x', { min: 9, then: { refs: ['i'] } }))] }))
})

test('6 想象标签（阻断 1）：整条想象或全空白的后记排在可见后记前面，两库完整结果相同', (t) => {
  const visibleNote = { at: iso(5), thought: COMMON + '后来想通了', feeling: ['释然'] }
  const A = writeStore(tmp(t), { exp: [rec('r', COMMON + '一件事', { later: [
    { at: iso(1), thought: '（想象）' + HZ + ' ' + HE, feeling: ['（想象）' + HZ] },
    { at: iso(2), thought: '   ', feeling: ['  '] },
    'not an object', 3, [HZ],
    visibleNote
  ] }), ...visible()] })
  const B = writeStore(tmp(t), { exp: [rec('r', COMMON + '一件事', { later: [visibleNote] }), ...visible()] })
  same({ A, B }, {}, { queries: [COMMON, HZ, HE, '后来想通'] })
  const r = run(A, '后来想通')
  const fields = r.items[0].records[0].fields.filter((f) => f.kind === 'laterThought')
  assert.deepEqual(fields.map((f) => f.laterIndex), [0], 'laterIndex 只数留下来的后记')
  // 不是对象的后记元素：字符串、数字、数组在投影时跳过（上面）；null 在库里的 loadView 就读不出来，整次 fail closed
  const nul = writeStore(tmp(t), { exp: [rec('r', COMMON + '一件事', { later: [null, visibleNote] })] })
  assert.deepStrictEqual(run(nul, COMMON), { error: 'SEARCH_STORE_UNREADABLE' })
})

// ---------------------------------------------------------------- 7. 库坏了
test('7 库坏了：经历文件混进想象抽屉的行、坏行；封存日志坏行；墓碑坏行，都报 SEARCH_STORE_UNREADABLE', (t) => {
  const base = [rec('v0', COMMON + '可见')]
  const stores = [
    { exp: [...base, { id: 'im', at: iso(1), imagined: true, text: COMMON }] },
    { exp: [...base, '{bad line'] },
    { exp: base, seal: ['{bad seal'] },
    { exp: base, tomb: ['{bad tomb'] },
    { exp: base, tomb: [tomb('x', { ambiguousIds: 'h' })] },
    { exp: [...base, '{bad line'], tomb: ['{bad tomb'] }
  ]
  for (const files of stores) {
    const dir = writeStore(tmp(t), files)
    for (const q of [COMMON, HZ]) assert.deepStrictEqual(run(dir, q), { error: 'SEARCH_STORE_UNREADABLE' }, JSON.stringify(files))
  }
})

// ---------------------------------------------------------------- 8. 会话键（库函数 allows）
test('8 会话键：库函数 allows 判否，连带引用它的行', (t) => {
  const allows = (row) => row.chatKey !== 'group:1'
  same(pair(t, { exp: [...visible(), hide(hiddenRec('g', { chatKey: 'group:1' })), hide(hiddenRec('x', { min: 9, then: { refs: ['g'] } }))] }), { allows })
})

test('8 会话键：不是字符串的键（0、false、["local:owner"]、对象）进不来，传不传 allows 都一样', (t) => {
  for (const chatKey of [0, false, ['local:owner'], { k: 'local:owner' }, 1, true]) {
    const files = { exp: [...visible(), hide(hiddenRec('k', { chatKey })), hide(hiddenRec('x', { min: 9, then: { refs: ['k'] } }))] }
    same(pair(t, files))
    same(pair(t, files), { allows: () => true })
  }
})

// ---------------------------------------------------------------- 9. 身份
test('9 身份：旧格式行、没有显式 id 的行、认领成功带 formerId 的行，整行进不来', (t) => {
  same(pair(t, { exp: [hide({ id: 'old1', ...legacyRow() }), ...visible()] }))
  same(pair(t, { exp: [hide(legacyRow()), ...visible()] }))
  same(pair(t, { exp: [...visible(), hide(hiddenRec('h', { formerId: 'hOld' }))] }))
})

// ---------------------------------------------------------------- 10. 别的经历的字段
test('10 别的经历的字段：X 身上带着只被 allows、keep 或 ambiguousIds 挡掉的 Y 的摘要和联想理由，都查不到', (t) => {
  const y = (extra = {}) => hide(rec('y', HZ + ' ' + HE + ' 只被挡掉的经历', { min: -10, ...extra }))
  // X 是可见的；Y 引用 X（X.citedBy 带 Y 的摘要），两者之间有一条联想（理由里放隐藏词），还有一章名字里也放
  const x = rec('x', COMMON + '可见的 X', { min: -20 })
  const yCites = (extra) => y({ ...extra, then: { refs: ['x'], state: { at: iso(-10), episode: EPISODE } } })
  const link = hide({ from: 'x', to: 'y', at: iso(-5), day: dayOf(-5), reason: '联想理由 ' + HZ + ' ' + HE })
  const chapter = hide({ id: 'ch_1', at: iso(-30), day: dayOf(-30), action: 'open', name: HZ + '之章', from: dayOf(-30), to: '', note: HE })
  const cases = [
    ['allows', { exp: [x, yCites(), ...visible()], links: [link], chapters: [chapter] }, { allows: (row) => row.id !== 'y' }],
    ['keep：会话键不是字符串', { exp: [x, yCites({ chatKey: 7 }), ...visible()], links: [link], chapters: [chapter] }, {}],
    ['keep：带旧别名', { exp: [x, yCites({ formerId: 'yOld' }), ...visible()], links: [link], chapters: [chapter] }, {}],
    ['ambiguousIds', { exp: [x, yCites(), ...visible()], links: [link], chapters: [chapter], tomb: [hide(tomb('gone', { ambiguousIds: ['y'] }))] }, {}]
  ]
  for (const [name, files, options] of cases) {
    t.diagnostic(name)
    const stores = pair(t, files)
    // 阳性条件：默认视图里 X 身上确实带着 Y 的东西，金丝雀才有意义
    const seen = JSON.stringify(exp.loadAll(stores.A).find((r) => r.id === 'x'))
    assert.ok(seen.includes(HZ), name + '：默认视图里 X 没带 Y 的摘要，夹具没造对')
    same(stores, options)
  }
})

// ---------------------------------------------------------------- 12. 分组
test('12 分组：同一来源、不同会话键、同名 episode，分成两组；全是空白的键和去掉空白的键也算两组', (t) => {
  const dir = writeStore(tmp(t), { exp: [
    rec('a1', COMMON + '甲会话', { chatKey: 'group:1' }),
    rec('b1', COMMON + '乙会话', { chatKey: 'group:2', min: 1 }),
    rec('a2', COMMON + '甲会话二', { chatKey: 'group:1', min: 2 }),
    rec('n1', COMMON + '没有会话键', { min: 3 }),
    rec('s1', COMMON + '带空白的键', { chatKey: ' group:1', min: 4 })
  ] })
  const r = run(dir, COMMON, { limit: 20, maxChars: null })
  const groups = r.items.map((i) => i.records.map((x) => x.id).join('+')).sort()
  assert.deepEqual(groups, ['a1+a2', 'b1', 'n1', 's1'])
  for (const item of r.items) assert.equal(item.episode, EPISODE)
})

// ---------------------------------------------------------------- 组合
test('组合：全部看不见时是 none，文字是 EMPTY_RECALL_NOTE，不是「放不下」', (t) => {
  const dir = writeStore(tmp(t), { exp: [hiddenRec('h'), hiddenRec('h2', { min: 1 })], seal: [seal('h'), seal('h2')] })
  for (const [lang, note] of [['zh', '这次没有找到相关的经历。可以说不确定，或者请对方补充，但不要编造。'],
    ['en', "This search found no matching experiences. You can say you're unsure or ask for more context. Don't invent details."]]) {
    assert.deepStrictEqual(run(dir, COMMON, { lang }), { status: 'none', text: note, moreGroups: 0, items: [] })
  }
})

test('组合：同组里藏掉首条、末条；藏掉的行原本会改变同分先后和 df', (t) => {
  same(pair(t, { exp: [hide(hiddenRec('h1', { min: -5 })), ...visible(3), hide(hiddenRec('h2', { min: 50 }))], seal: [hide(seal('h1')), hide(seal('h2'))] }))
  // 两组同分：G2 的一条隐藏行排在文件最前面，漏了就会让 G2 的先后提前；隐藏行里公共词很多，漏了 df 也会变
  const g = (id, ep, min, hidden = false) => {
    const row = hidden
      ? hiddenRec(id, { min, then: { text: (COMMON + ' ').repeat(8) + HZ, state: { at: iso(min), episode: ep } } })
      : rec(id, COMMON + '同分', { min, then: { state: { at: iso(min), episode: ep } } })
    return hidden ? hide(row) : row
  }
  same(pair(t, { exp: [g('h', '二', -9, true), g('a', '一', 0), g('b', '二', 1)], seal: [hide(seal('h'))] }))
})

test('组合：只有后记命中', (t) => {
  const v = rec('v', '一件事', { later: [{ at: iso(3), thought: COMMON + '是后来才想起的' }] })
  same(pair(t, { exp: [v, hide(hiddenRec('h'))], seal: [hide(seal('h'))] }))
  const fields = run(writeStore(tmp(t), { exp: [v] }), COMMON).items[0].records[0].fields
  assert.deepEqual(fields.filter((f) => f.text.includes(COMMON)).map((f) => f.kind), ['laterThought'], '命中只在后记上')
})

test('组合：预算刚好触发省略，「这组还有 N 条」只数看得见的', (t) => {
  const long = (i) => rec('v' + i, COMMON + '长'.repeat(700) + i, { min: i })
  const files = { exp: [hide(hiddenRec('h1', { min: -3 })), ...[0, 1, 2, 3, 4].map(long), hide(hiddenRec('h2', { min: 9 }))], seal: [hide(seal('h1')), hide(seal('h2'))] }
  const stores = pair(t, files)
  same(stores, { maxChars: 2000 })
  const r = run(stores.A, COMMON, { maxChars: 2000 })
  assert.equal(r.status, 'partial')
  assert.match(r.text, /这组还有 \d 条没放下/)
  const shown = r.items[0].records.length
  assert.ok(r.text.includes('这组还有 ' + (5 - shown) + ' 条没放下'))
})

test('组合：同一进程里先后查两个库，没有跨库缓存', (t) => {
  const A = writeStore(tmp(t), { exp: [rec('a', COMMON + '甲库')] })
  const B = writeStore(tmp(t), { exp: [rec('b', COMMON + '乙库')] })
  const a1 = run(A, COMMON)
  const b1 = run(B, COMMON)
  const a2 = run(A, COMMON)
  assert.deepStrictEqual(a1, a2)
  assert.deepEqual(b1.items[0].records.map((r) => r.id), ['b'])
  assert.deepEqual(a1.items[0].records.map((r) => r.id), ['a'])
})

test('state 里的隐藏 episode 名不影响分组和时间范围', (t) => {
  const stores = pair(t, { exp: [hide(hiddenRec('h', { pos: 'state', min: -500 })), ...visible(3)], seal: [hide(seal('h'))] })
  same(stores, {}, { queries: [COMMON, HZ + '之夜', HZ] })
  const r = run(stores.A, COMMON)
  assert.equal(r.items.length, 1)
  assert.equal(r.items[0].from, iso(0))
  assert.equal(r.items[0].episode, EPISODE)
  assert.ok(!JSON.stringify(r).includes(HE))
})

// ---------------------------------------------------------------- 14. 读的过程中库变了（统一身份第 3 单的一致读）
test('14 读到一半封存：整次重算，结果跟一开始就没有那条的库完全相同', (t) => {
  const { A, B } = pair(t, { exp: [hide(hiddenRec('h')), ...visible()] })
  for (const q of QUERIES) {
    let calls = 0
    readHook.beforeVerify = (dir, attempt) => {
      if (dir !== A) return
      calls += 1
      if (attempt === 0) fs.appendFileSync(path.join(A, 'seal-events.jsonl'), JSON.stringify(seal('h', 1)) + '\n')
    }
    try {
      assert.deepStrictEqual(run(A, q), run(B, q), '查「' + q + '」')
    } finally {
      readHook.beforeVerify = null
      fs.rmSync(path.join(A, 'seal-events.jsonl'), { force: true })
    }
    assert.equal(calls, 2, '第一次变化后必须完整重算一次')
  }
})

test('14 连着变两次：报 SEARCH_STORE_BUSY，不交半截结果', (t) => {
  const dir = writeStore(tmp(t), { exp: visible() })
  let calls = 0
  readHook.beforeVerify = (changed) => {
    if (changed !== dir) return
    calls += 1
    fs.appendFileSync(path.join(dir, 'seal-events.jsonl'), JSON.stringify(seal('other' + calls, calls)) + '\n')
  }
  t.after(() => { readHook.beforeVerify = null })
  assert.deepStrictEqual(run(dir, COMMON), { error: 'SEARCH_STORE_BUSY' })
  assert.equal(calls, 2)
  readHook.beforeVerify = null
  assert.equal(run(dir, COMMON).status, 'ok', '不再变化后照常能查')
})

test('14 墓碑在读完之后、算完之前写进来：墓碑也在同一次一致读里，重算后那条看不见', (t) => {
  // 钩子只能在核验前动手；这里借 allows（读完墓碑之后才被调用）在中途写墓碑，
  // 墓碑要是不在外层一致读里，这次变化就漏过去了
  const { A, B } = pair(t, { exp: [hide(hiddenRec('h')), ...visible()] })
  for (const q of QUERIES) {
    let fired = false
    const allows = () => {
      if (!fired) { fired = true; fs.appendFileSync(path.join(A, 'tombstones.jsonl'), JSON.stringify(tomb('h')) + '\n') }
      return true
    }
    try {
      assert.deepStrictEqual(run(A, q, { allows }), run(B, q), '查「' + q + '」')
    } finally {
      fs.rmSync(path.join(A, 'tombstones.jsonl'), { force: true })
    }
  }
})
