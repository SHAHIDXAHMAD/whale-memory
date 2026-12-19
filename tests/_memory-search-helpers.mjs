// memory_search / searchMemory 测试共用的造库工具。数据全是虚构的，只写进系统临时目录。
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { safeRemove, tmpDir } from './_safety.mjs'
import { searchMemory } from '../packages/core/lib/memory-search.js'

// 隐藏词：中文一个、英文一个。公共词：每条可见记录都带。
export const HZ = '鲸歌'
export const HE = 'zephyrine'
export const COMMON = '灯塔'
export const HIDDEN_QUERIES = [HZ, HE, COMMON + ' ' + HZ]
export const QUERIES = [COMMON, ...HIDDEN_QUERIES]
export const T0 = Date.parse('2026-03-01T10:00:00.000Z')
export const iso = (min = 0) => new Date(T0 + min * 60000).toISOString()
export const dayOf = (min = 0) => iso(min).slice(0, 10)
export const EPISODE = '灯塔那晚'

// 一条 v1 经历。then 里的字段可以覆盖；state 默认同一个 episode
export function rec(id, text, { min = 0, then = {}, ...extra } = {}) {
  return {
    id, at: iso(min), day: dayOf(min), source: 'chat', kind: '其它', weight: 'normal',
    then: { text, scene: '', thought: '', feeling: [], quote: null, refs: [], state: { at: iso(min), episode: EPISODE }, ...then },
    later: [], ...extra
  }
}

// 隐藏词放在哪一处
export const POSITIONS = ['text', 'scene', 'thought', 'feeling', 'quote', 'quoteSource', 'laterThought', 'laterFeeling', 'state']
const secret = HZ + ' ' + HE

// 一条带隐藏词的经历。pos 为 null 时每一处都放；state 里放隐藏的 episode 名
export function hiddenRec(id, { pos = null, min = -100, then = {}, ...extra } = {}) {
  const all = pos === null
  const put = (p) => all || pos === p
  const laterNote = (put('laterThought') || put('laterFeeling'))
    ? [{ at: iso(min + 1), thought: put('laterThought') ? secret : COMMON + '后记', ...(put('laterFeeling') ? { feeling: [HZ, HE] } : {}) }]
    : []
  return rec(id, COMMON + (put('text') ? ' ' + secret : '隐藏行'), {
    min,
    then: {
      scene: put('scene') ? secret : '',
      thought: put('thought') ? secret : '',
      feeling: put('feeling') ? [HZ, HE] : [],
      quote: put('quote') || put('quoteSource') ? { text: put('quote') ? secret : '引文', source: put('quoteSource') ? secret : '出处' } : null,
      state: { at: iso(min), episode: put('state') ? HZ + '之夜' : EPISODE },
      ...then
    },
    later: laterNote,
    ...extra
  })
}

export const hide = (value) => ({ hidden: value })
const isHidden = (value) => value && typeof value === 'object' && Object.keys(value).length === 1 && 'hidden' in value
const FILES = { exp: 'self-experience.jsonl', seal: 'seal-events.jsonl', later: 'later-events.jsonl', tomb: 'tombstones.jsonl', links: 'link-events.jsonl', chapters: 'chapter-events.jsonl' }

export function tmp(t, prefix = 'whale-search-') {
  const dir = tmpDir(prefix)
  t.after(() => safeRemove(dir))
  return dir
}

// files：{ exp: [...], seal: [...], ... }，元素是对象或原样的一行字符串
export function writeStore(dir, files) {
  fs.mkdirSync(dir, { recursive: true })
  for (const [kind, rows] of Object.entries(files)) {
    if (!rows || !rows.length) continue
    const name = FILES[kind]
    if (!name) throw new Error('unknown file kind ' + kind)
    fs.writeFileSync(path.join(dir, name), rows.map((r) => typeof r === 'string' ? r : JSON.stringify(r)).join('\n') + '\n')
  }
  return dir
}

// 一对库：A 带「看不见的东西」（hide 包着的），B 不带；看得见的部分逐字节相同
export function pair(t, files) {
  const A = tmp(t, 'whale-search-a-')
  const B = tmp(t, 'whale-search-b-')
  const pick = (withHidden) => Object.fromEntries(Object.entries(files).map(([kind, rows]) => [kind,
    rows.filter((r) => withHidden || !isHidden(r)).map((r) => isHidden(r) ? r.hidden : r)]))
  writeStore(A, pick(true))
  writeStore(B, pick(false))
  for (const kind of Object.keys(files)) {
    const visible = (dir) => {
      const file = path.join(dir, FILES[kind])
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    }
    if (files[kind].every((r) => !isHidden(r))) assert.equal(visible(A), visible(B))
  }
  return { A, B }
}

export function run(dir, query, options) {
  try {
    // allows 必填：测试没给就按单会话宿主的写法全放行
    return searchMemory(dir, query, options && !Object.hasOwn(options, 'allows') ? { allows: () => true, ...options } : (options ?? { allows: () => true }))
  } catch (error) {
    return { error: error.code || String(error) }
  }
}

const tick = (r) => JSON.stringify(r)

// 比法：完整结果直接比（status、text、items 全部），隐藏词和公共词都查；B 里至少有一条可见记录命中公共词
export function same({ A, B }, options = {}, { queries = QUERIES, needHit = true } = {}) {
  for (const q of queries) {
    const a = run(A, q, typeof options === 'function' ? options() : options)
    const b = run(B, q, typeof options === 'function' ? options() : options)
    assert.deepStrictEqual(a, b, '查「' + q + '」两库结果不同')
    assert.equal(tick(a), tick(b), '查「' + q + '」两库序列化结果不同')
    if (!a.error) for (const word of [HZ, HE]) assert.ok(!a.text.includes(word), '查「' + q + '」交出了隐藏词 ' + word)
  }
  if (needHit) {
    const b = run(B, COMMON, typeof options === 'function' ? options() : options)
    assert.ok(!b.error && b.status !== 'none', '阳性条件：B 库里得有一条可见记录命中公共词')
  }
}
