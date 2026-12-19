// 主动查询档 B 单：searchMemory 的参数、报错、后端、allows 的各种坏法、只读、不联网、静态依赖（设计 v2 第六、七、八节）。
// 金丝雀（两库比完整结果）在 memory-search-canary.test.mjs，MCP 和 serve 在 memory-search-mcp.test.mjs。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import { fileURLToPath } from 'node:url'
import { SEARCH_ERROR_MESSAGES, searchMemory as rawSearch } from '../packages/core/lib/memory-search.js'
// allows 必填：没给 allows 的用例按单会话宿主的写法补上全放行；专门测「缺 allows」的用 rawSearch
const ALL = () => true
const searchMemory = (dir, query, options) => rawSearch(dir, query,
  options !== null && typeof options === 'object' && !Array.isArray(options) && !(options instanceof Map) && Object.getPrototypeOf(options) !== Object.prototype && Object.getPrototypeOf(options) !== null ? options
    : options === undefined ? { allows: ALL } : options !== null && typeof options === 'object' && !Array.isArray(options) && !(options instanceof Map) && !Object.hasOwn(options, 'allows') ? { allows: ALL, ...options } : options)
import { laterNoteHasContent, projectRecord, searchRows } from '../packages/core/lib/search-core.js'
import * as core from '../packages/core/index.js'
import { COMMON, HZ, iso, dayOf, rec, run, tmp, writeStore } from './_memory-search-helpers.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const store = (t, rows = [rec('v0', COMMON + '可见记录')], more = {}) => writeStore(tmp(t), { exp: rows, ...more })
const code = (fn) => { try { fn(); return 'no error' } catch (e) { return e.code } }

test('根入口导出 searchMemory（实验层），跟库里的是同一个函数', () => {
  assert.equal(core.searchMemory, rawSearch)
  const tiers = JSON.parse(fs.readFileSync(path.join(root, 'packages/core/api-tiers.json'), 'utf8'))
  assert.equal(tiers.index.searchMemory, 'experimental')
})

test('laterNoteHasContent 跟 projectRecord 同一套判断', () => {
  const notes = [
    { thought: '想通了' }, { thought: '   ' }, { thought: '（想象）全是想象' }, { thought: '  （想象）x' },
    { feeling: ['  ', '释然'] }, { feeling: ['（imagined）x'] }, { feeling: 'not array' }, { thought: 3 }, {}, null, 'x',
    { thought: '真的（想象）假的' }, { thought: '', feeling: [] }
  ]
  for (const note of notes) {
    const projected = projectRecord({ id: 'a', then: { text: '' }, later: [note] })
    assert.equal(laterNoteHasContent(note), projected.hasContent, JSON.stringify(note))
  }
})

// ---------------------------------------------------------------- 参数
test('参数：dir、query、options 的边界', (t) => {
  const dir = store(t)
  assert.equal(code(() => searchMemory('', COMMON)), 'SEARCH_ARG_INVALID')
  assert.equal(code(() => searchMemory(null, COMMON)), 'SEARCH_ARG_INVALID')
  for (const q of ['', '   ', null, 3, ['灯塔']]) assert.equal(code(() => searchMemory(dir, q)), 'SEARCH_ARG_INVALID', String(q))
  assert.equal(searchMemory(dir, '🐋'.repeat(500)).status, 'none', '500 个码点（1000 个 UTF-16 单元）可以')
  assert.equal(code(() => searchMemory(dir, '🐋'.repeat(501))), 'SEARCH_ARG_INVALID')
  assert.equal(searchMemory(dir, COMMON + '灯'.repeat(498)).status !== undefined, true)
  assert.equal(code(() => searchMemory(dir, COMMON + '灯'.repeat(499))), 'SEARCH_ARG_INVALID', '501 个码点')
  for (const options of [null, [], 'x', 3, new Map(), Object.create({ limit: 3 })]) {
    assert.equal(code(() => searchMemory(dir, COMMON, options)), 'SEARCH_ARG_INVALID', String(options))
  }
  assert.equal(searchMemory(dir, COMMON, undefined).status, 'ok')
  assert.equal(searchMemory(dir, COMMON, Object.assign(Object.create(null), { allows: ALL })).status, 'ok')
  // allows 必填：不传、传 undefined、空选项都报参数错
  assert.equal(code(() => rawSearch(dir, COMMON)), 'SEARCH_ARG_INVALID')
  assert.equal(code(() => rawSearch(dir, COMMON, {})), 'SEARCH_ARG_INVALID')
  assert.equal(code(() => rawSearch(dir, COMMON, { allows: undefined })), 'SEARCH_ARG_INVALID')
  assert.equal(code(() => rawSearch(dir, COMMON, Object.create(null))), 'SEARCH_ARG_INVALID')
})

test('参数：未知选项（含 includeSealed）一律报错', (t) => {
  const dir = store(t)
  for (const key of ['includeSealed', 'reason', 'backend', 'noteVariant', 'packing', 'keep', 'layer']) {
    assert.equal(code(() => searchMemory(dir, COMMON, { [key]: true })), 'SEARCH_ARG_INVALID', key)
  }
  assert.equal(code(() => searchMemory(dir, COMMON, { [Symbol('x')]: 1 })), 'SEARCH_ARG_INVALID')
  assert.equal(searchMemory(dir, COMMON, { allows: ALL, limit: undefined, maxChars: undefined, asOf: undefined, lang: undefined }).status, 'ok', '值为 undefined 的已知键当没传')
})

test('参数：limit、maxChars、lang、allows', (t) => {
  const dir = store(t)
  for (const limit of [0, 21, 1.5, '5', NaN, Infinity, null, -1, 2 ** 53]) assert.equal(code(() => searchMemory(dir, COMMON, { limit })), 'SEARCH_ARG_INVALID', String(limit))
  for (const limit of [1, 20]) assert.equal(searchMemory(dir, COMMON, { limit }).status, 'ok')
  for (const maxChars of [1999, 0, 2000.5, '16000', Infinity, NaN, -1]) assert.equal(code(() => searchMemory(dir, COMMON, { maxChars })), 'SEARCH_ARG_INVALID', String(maxChars))
  for (const maxChars of [2000, null, 64000]) assert.equal(searchMemory(dir, COMMON, { maxChars }).status, 'ok')
  for (const lang of ['zh-CN', 'EN', '', null]) assert.equal(code(() => searchMemory(dir, COMMON, { lang })), 'SEARCH_ARG_INVALID', String(lang))
  for (const allows of [true, 'x', {}, null]) assert.equal(code(() => searchMemory(dir, COMMON, { allows })), 'SEARCH_ARG_INVALID', String(allows))
})

test('参数：默认值是 limit 10、maxChars 16000、lang zh、noteVariant A', (t) => {
  const rows = Array.from({ length: 12 }, (_, i) => rec('v' + i, COMMON + '第' + i + '件', { min: i, then: { state: { at: iso(i), episode: '组' + i } } }))
  const dir = store(t, rows)
  const got = searchMemory(dir, COMMON)
  assert.equal(got.items.length, 10)
  assert.equal(got.moreGroups, 0)
  assert.ok(got.text.endsWith('这些是按字面找到的原文，按时间排。'))
  const pure = searchRows(rows, COMMON, { limit: 10, maxChars: 16000, lang: 'zh', noteVariant: 'A' })
  assert.deepStrictEqual(got, pure, '这个库里没有要挡的，结果跟直接调 searchRows 一样')
})

test('参数：asOf 只收 YYYY-MM-DD 和带时区的完整时间，再交给库里的 parseAsOf 试一次', (t) => {
  const dir = store(t)
  const bad = ['0099-12-31', '0000-01-01', '2026-02-30', '2026/01/02', '2026-1-2', 'garbage', '1', '2026-01-02T12:00', '2026-01-02T12:00:00',
    '2026-01-02 12:00:00Z', '2026-01-02T24:00:00Z', '2026-01-02T12:00:00+15:00', ' 2026-01-02', '', 123, new Date(), false, ['2026-01-02']]
  for (const asOf of bad) assert.equal(code(() => searchMemory(dir, COMMON, { asOf })), 'SEARCH_ARG_INVALID', String(asOf))
  for (const asOf of ['2026-03-01', '2026-03-01T10:00Z', '2026-03-01T18:00:00+08:00', '2026-03-01T10:00:00.5-00:30', '2026-03-01T10:00:00.123Z', null]) {
    assert.ok(['ok', 'none'].includes(searchMemory(dir, COMMON, { asOf }).status), String(asOf))
  }
  assert.equal(searchMemory(dir, COMMON, { asOf: '2026-03-01T09:59:59Z' }).status, 'none', 'asOf 在记录之前')
  assert.equal(searchMemory(dir, COMMON, { asOf: '2026-03-01T10:00:00Z' }).status, 'ok')
})

test('报错对象：message 固定，不带路径、原文和 cause', (t) => {
  const dir = store(t, [rec('v0', COMMON), '{bad line'])
  const cases = [
    () => searchMemory(dir, COMMON, { includeSealed: true }),
    () => searchMemory(dir, COMMON),
    () => searchMemory(dir, COMMON, { allows: () => { throw new Error('HOST-SECRET ' + dir) } })
  ]
  for (const fn of cases) {
    let error = null
    try { fn() } catch (e) { error = e }
    assert.ok(error instanceof Error)
    assert.equal(error.message, error.code + '：' + SEARCH_ERROR_MESSAGES[error.code])
    assert.ok(!('cause' in error))
    assert.deepEqual(Object.keys(error), ['code', 'publicMessage'])
    assert.equal(error.publicMessage, true)
    assert.ok(!error.message.includes(dir) && !error.message.includes('HOST-SECRET') && !error.message.includes('1'))
  }
})

// ---------------------------------------------------------------- 11. 后端
test('11 后端：数据目录里有 memory.sqlite 就报 SEARCH_BACKEND_UNSUPPORTED，先验参数再看后端', (t) => {
  const dir = store(t)
  fs.writeFileSync(path.join(dir, 'memory.sqlite'), '')
  assert.equal(code(() => searchMemory(dir, COMMON)), 'SEARCH_BACKEND_UNSUPPORTED')
  assert.equal(code(() => searchMemory(dir, COMMON, { limit: 0 })), 'SEARCH_ARG_INVALID')
})

// ---------------------------------------------------------------- 13. allows 的各种坏法
test('13 allows：返回 1、"true"、undefined、null、对象，或同步 throw，整次报 SEARCH_ALLOWS_INVALID', (t) => {
  const dir = store(t, [rec('v0', COMMON + '一'), rec('v1', COMMON + '二', { min: 1 })])
  for (const out of [1, 'true', undefined, null, {}, 0, 'false']) {
    assert.equal(code(() => searchMemory(dir, COMMON, { allows: () => out })), 'SEARCH_ALLOWS_INVALID', String(out))
  }
  // 第一条放行、第二条坏掉：照样整次报错，不交出任何结果
  assert.equal(code(() => searchMemory(dir, COMMON, { allows: (row) => row.id === 'v0' ? true : 1 })), 'SEARCH_ALLOWS_INVALID')
  let error = null
  try { searchMemory(dir, COMMON, { allows: () => { throw new Error('HOST-SECRET lookup failed') } }) } catch (e) { error = e }
  assert.equal(error.code, 'SEARCH_ALLOWS_INVALID')
  assert.ok(!JSON.stringify({ m: error.message, s: error.stack }).includes('HOST-SECRET'))
})

test('13 allows：返回 Promise（含 async throw、Promise.reject）报错，进程不退出、没有 unhandledRejection', async (t) => {
  const dir = store(t, [rec('v0', COMMON + '一'), rec('v1', COMMON + '二', { min: 1 })])
  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(String(reason))
  process.on('unhandledRejection', onUnhandled)
  t.after(() => process.off('unhandledRejection', onUnhandled))
  const thenable = { then(resolve, reject) { reject(new Error('HOST-SECRET thenable')) } }
  const badThen = { get then() { throw new Error('HOST-SECRET getter') } }
  const allowsList = [
    () => Promise.resolve(true),
    async (row) => { if (row.id === 'v0') throw new Error('HOST-SECRET host lookup failed for ' + row.id); return true },
    () => Promise.reject(new Error('HOST-SECRET rejected')),
    () => thenable,
    () => badThen
  ]
  for (const allows of allowsList) assert.equal(code(() => searchMemory(dir, COMMON, { allows })), 'SEARCH_ALLOWS_INVALID')
  await new Promise((resolve) => setTimeout(resolve, 50))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(unhandled, [])
})

test('13 allows：拿到的是每行一份全新的、深冻结的拷贝，只有 id、source、chatKey、at、day、kind、state', (t) => {
  const dir = store(t, [rec('v0', COMMON + '一', { chatKey: 'local:owner', then: { state: { at: iso(0), episode: 'e', nested: { a: [1] } } } }), rec('v1', COMMON + '二', { min: 1 })])
  const seen = []
  const result = searchMemory(dir, COMMON, { allows: (row) => {
    seen.push(row)
    assert.ok(Object.isFrozen(row) && Object.isFrozen(row.state || {}))
    if (row.state?.nested) {
      assert.ok(Object.isFrozen(row.state.nested.a))
      assert.throws(() => { row.state.nested.a.push(2) })
    }
    return true
  } })
  assert.equal(result.status, 'ok')
  assert.deepEqual(seen.map((r) => Object.keys(r)), [['id', 'source', 'chatKey', 'at', 'day', 'kind', 'state'], ['id', 'source', 'chatKey', 'at', 'day', 'kind', 'state']])
  assert.equal(seen[0].chatKey, 'local:owner')
  assert.notEqual(seen[0], seen[1])
  // 第二次查询拿到的是新拷贝
  const again = []
  searchMemory(dir, COMMON, { allows: (row) => { again.push(row); return true } })
  assert.notEqual(again[0], seen[0])
  assert.deepStrictEqual(again[0], seen[0])
})

test('13 allows：进不了 keep 的行不交给宿主 allows（keep 在前）', (t) => {
  const dir = store(t, [rec('v0', COMMON), rec('k', COMMON, { chatKey: 0 }), rec('h', COMMON, { formerId: 'hOld' }), rec('i', '（想象）' + COMMON)])
  const ids = []
  searchMemory(dir, COMMON, { allows: (row) => { ids.push(row.id); return true } })
  assert.deepEqual(ids, ['v0'])
})

// ---------------------------------------------------------------- 只读、零依赖、不调模型
const WRITE_FNS = ['writeFileSync', 'appendFileSync', 'writeSync', 'writevSync', 'mkdirSync', 'mkdtempSync', 'renameSync', 'unlinkSync', 'rmSync', 'rmdirSync',
  'copyFileSync', 'cpSync', 'truncateSync', 'ftruncateSync', 'symlinkSync', 'linkSync', 'chmodSync', 'chownSync', 'utimesSync', 'futimesSync', 'fchmodSync',
  'writeFile', 'appendFile', 'write', 'writev', 'mkdir', 'mkdtemp', 'rename', 'unlink', 'rm', 'rmdir', 'copyFile', 'cp', 'truncate', 'ftruncate',
  'symlink', 'link', 'chmod', 'chown', 'utimes', 'createWriteStream']
const PROMISE_FNS = ['writeFile', 'appendFile', 'mkdir', 'mkdtemp', 'rename', 'unlink', 'rm', 'rmdir', 'copyFile', 'cp', 'truncate', 'symlink', 'link', 'chmod', 'chown', 'utimes', 'open']

function snapshot(dir) {
  const out = {}
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
      const r = rel ? rel + '/' + name : name
      const st = fs.statSync(path.join(dir, r))
      if (st.isDirectory()) { out[r + '/'] = 'dir'; walk(r) } else out[r] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, r))).digest('hex') + ':' + st.mtimeMs
    }
  }
  walk('')
  return out
}

test('只读：查询期间 fs 的写类函数（含 promises 版）都换成报错的桩，fetch 也是；前后数据目录和父目录逐文件比哈希', (t) => {
  const parent = tmp(t, 'whale-search-ro-')
  const dir = path.join(parent, 'mem')
  writeStore(dir, {
    exp: [rec('v0', COMMON + '可见'), rec('h', COMMON + HZ, { min: 1 }), rec('c', COMMON + '引用', { min: 2, then: { refs: ['h'] } })],
    seal: [{ id: 'h', action: 'seal', at: iso(1), day: dayOf(1), note: '' }],
    later: [{ id: 'v0', at: iso(3), day: dayOf(3), thought: COMMON + '后记' }],
    tomb: [{ v: 1, id: 'gone', at: iso(0), reason: 'r', actor: 'test', hash: '0'.repeat(64) }]
  })
  const before = snapshot(parent)
  const saved = new Map()
  const savedPromises = new Map()
  const calls = []
  const trap = (name) => function () { calls.push(name); throw new Error('write during search: ' + name) }
  const realOpenSync = fs.openSync
  const realFetch = globalThis.fetch
  try {
    for (const name of WRITE_FNS) if (typeof fs[name] === 'function') { saved.set(name, fs[name]); fs[name] = trap(name) }
    saved.set('openSync', realOpenSync)
    fs.openSync = function (file, flags = 'r', ...rest) {
      if (flags !== 'r' && flags !== fs.constants.O_RDONLY) { calls.push('openSync:' + flags); throw new Error('write open during search') }
      return realOpenSync.call(this, file, flags, ...rest)
    }
    for (const name of PROMISE_FNS) if (typeof fs.promises[name] === 'function') { savedPromises.set(name, fs.promises[name]); fs.promises[name] = trap('promises.' + name) }
    syncBuiltinESMExports()
    globalThis.fetch = () => { calls.push('fetch'); throw new Error('network during search') }
    for (const q of [COMMON, HZ, '后记']) for (const options of [{}, { maxChars: null }, { asOf: '2026-03-01T10:01:00Z' }, { allows: () => true }]) {
      const r = searchMemory(dir, q, options)
      assert.ok(['ok', 'none', 'partial'].includes(r.status))
    }
    assert.equal(code(() => searchMemory(dir, COMMON, { allows: () => 1 })), 'SEARCH_ALLOWS_INVALID')
  } finally {
    for (const [name, fn] of saved) fs[name] = fn
    for (const [name, fn] of savedPromises) fs.promises[name] = fn
    syncBuiltinESMExports()
    globalThis.fetch = realFetch
  }
  assert.deepEqual(calls, [])
  assert.deepEqual(snapshot(parent), before)
})

// ---------------------------------------------------------------- 静态检查
test('静态检查：注入、醒来、active-memory、线索表、self-prompt 都不（直接或间接）import memory-search.js', () => {
  const lib = path.join(root, 'packages/core/lib')
  const importsOf = (file) => {
    const text = fs.readFileSync(file, 'utf8')
    const specs = [...text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)].map((m) => m[1])
    return specs.map((s) => path.resolve(path.dirname(file), s))
  }
  for (const entry of ['injection.js', 'waking.js', 'active-memory.js', 'cue-table.js', 'self-prompt.js']) {
    const seen = new Set()
    const stack = [path.join(lib, entry)]
    while (stack.length) {
      const file = stack.pop()
      if (seen.has(file) || !fs.existsSync(file)) continue
      seen.add(file)
      stack.push(...importsOf(file))
    }
    assert.ok(seen.size > 1, entry + ' 的依赖没扫到')
    assert.ok(![...seen].some((f) => path.basename(f) === 'memory-search.js'), entry + ' 间接引到了 memory-search.js')
  }
})

test('sourcedVisibleRows 没写进 memory-layers.d.ts，公开的 memoryLayers 也没有它', () => {
  assert.ok(!fs.readFileSync(path.join(root, 'packages/core/lib/memory-layers.d.ts'), 'utf8').includes('sourcedVisibleRows'))
  assert.equal(core.memoryLayers.sourcedVisibleRows, undefined)
})

test('空库、目录不存在：查空是 none', (t) => {
  const dir = tmp(t)
  assert.equal(run(dir, COMMON).status, 'none')
  assert.equal(run(path.join(dir, 'missing'), COMMON).status, 'none')
})
