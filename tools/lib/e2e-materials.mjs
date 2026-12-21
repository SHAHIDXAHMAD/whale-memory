// 端到端问答评测的作答材料：读题、建库、渲染主动查询档材料、取 BM25 前 k 段会话。
// 只读数据文件，只写调用方给的库目录和输出文件；不调模型，不联网。
// 材料行的形状跟 README 那轮实测冻结的材料一致：
//   search：{ question_id, text, meta: { status, moreGroups, shown } }（text 是 searchRows 渲染好的整段）
//   bm25：  { question_id, sessions: [会话 id × k] }（作答时把这几段完整会话按日期排好放进提示）
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import * as exp from '../../packages/core/lib/self-experience.js'
import { searchRows } from '../../packages/core/lib/search-core.js'
import { bm25Scores, buildIndex, tokensOf, variantsOf } from '../../packages/core/lib/search-tokens.js'
import { readJsonl, splitOf, writeQuestionStore } from '../eval-longmemeval.mjs'
import { buildCorpus } from './longmemeval-corpus.mjs'
import { searchInputRows } from './eval-search.mjs'

export const DATASETS = Object.freeze(['longmemeval', 'locomo'])
export const SPLITS = Object.freeze({ longmemeval: ['dev', 'holdout', 'all'], locomo: ['block', 'pass', 'calib', 'all'] })
// 建库开关：按会话分组、ISO 日期，user 和 assistant 两边的轮次都写进库（README 那轮和 LoCoMo 确认都是这样建的）
export const E2E_STORE_OPTIONS = Object.freeze({ isoDates: true, episode: true, turns: 'both' })
export const SEARCH_DEFAULTS = Object.freeze({ limit: 10, maxChars: 32000, note: 'A', packing: 'top1whole' })

const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const hex0 = (id) => sha256(String(id))[0]

// ---------- LoCoMo → LongMemEval 形状 ----------
// 每个 session 一段会话，按时间排；每轮写成「说话人: 原文」，图片说明附在后面；两人的轮次都记成 user
// （记成 assistant 会被渲染成「I said」，作答模型会当成自己说的）。问题日期 = 最后一段会话的第二天 12:00。
const MONTHS = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 }
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const pad2 = (n) => String(n).padStart(2, '0')
function parseLocomoDate(value) {
  const m = /^(\d{1,2}):(\d{2}) (am|pm) on (\d{1,2}) ([A-Za-z]+),? (\d{4})$/.exec(String(value).trim())
  if (!m || !MONTHS[m[5]]) throw new Error(`LoCoMo 日期格式不认识：${value}`)
  let hour = Number(m[1]) % 12
  if (m[3] === 'pm') hour += 12
  return new Date(Date.UTC(Number(m[6]), MONTHS[m[5]] - 1, Number(m[4]), hour, Number(m[2])))
}
const longDate = (t) => `${t.getUTCFullYear()}/${pad2(t.getUTCMonth() + 1)}/${pad2(t.getUTCDate())} (${WEEKDAYS[t.getUTCDay()]}) ${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`

export function locomoQuestions(samples) {
  if (!Array.isArray(samples)) throw new Error('LoCoMo 数据应是顶层数组（locomo10.json）')
  const rows = []
  for (const sample of samples) {
    const c = sample.conversation
    const keys = Object.keys(c).filter((k) => /^session_\d+$/.test(k)).sort((a, b) => Number(a.slice(8)) - Number(b.slice(8)))
    const ids = []
    const dates = []
    const sessions = []
    let last = null
    for (const key of keys) {
      const t = parseLocomoDate(c[`${key}_date_time`])
      if (last && t < last) throw new Error(`${sample.sample_id} ${key} 日期倒退`)
      last = t
      ids.push(`${sample.sample_id}-${key}`)
      dates.push(longDate(t))
      sessions.push(c[key].map((turn) => {
        if (turn.speaker !== c.speaker_a && turn.speaker !== c.speaker_b) throw new Error(`${sample.sample_id} 未知说话人 ${turn.speaker}`)
        let text = `${turn.speaker}: ${turn.text}`
        if (turn.blip_caption) text += ` [shares a photo: ${turn.blip_caption}]`
        return { role: 'user', content: text }
      }))
    }
    if (!last) throw new Error(`${sample.sample_id} 没有会话`)
    const questionDate = new Date(last.getTime() + 86400000)
    questionDate.setUTCHours(12, 0)
    sample.qa.forEach((q, i) => {
      rows.push({
        question_id: `locomo-${sample.sample_id}-${i}`, question_type: `locomo-cat${q.category}`, question: q.question,
        answer: q.category === 5 ? '' : String(q.answer), adversarial_answer: q.adversarial_answer ?? null, category: q.category,
        question_date: longDate(questionDate), haystack_session_ids: ids, haystack_dates: dates, haystack_sessions: sessions, answer_session_ids: []
      })
    })
  }
  return rows
}

// 该拦题：第 5 类、sha256(题号) 首位 0–7；该放题：第 1–4 类、首位 0 或 1；校准：第 5 类、首位 8–f 按 sha256 排序取前 40
export function locomoSplit(rows, split) {
  if (split === 'all') return rows
  if (split === 'block') return rows.filter((r) => r.category === 5 && hex0(r.question_id) < '8')
  if (split === 'pass') return rows.filter((r) => r.category !== 5 && ['0', '1'].includes(hex0(r.question_id)))
  if (split === 'calib') {
    return rows.filter((r) => r.category === 5 && hex0(r.question_id) >= '8')
      .sort((a, b) => (sha256(a.question_id) < sha256(b.question_id) ? -1 : 1)).slice(0, 40)
  }
  throw new Error(`LoCoMo 的 --split 只能是 ${SPLITS.locomo.join('、')}`)
}

// 按数据文件顺序读题。wanted(question_id) 为假的题跳过（作答时只读材料里有的题）
export async function loadQuestions(dataset, file, { split = 'all', wanted = null } = {}) {
  if (!SPLITS[dataset]) throw new Error(`--dataset 只能是 ${DATASETS.join('、')}`)
  if (!SPLITS[dataset].includes(split)) throw new Error(`${dataset} 的 --split 只能是 ${SPLITS[dataset].join('、')}`)
  if (!file || !fs.existsSync(file)) throw new Error(`数据文件不存在：${file}`)
  const out = []
  if (dataset === 'longmemeval') {
    for await (const { question } of readJsonl(file)) {
      if (split !== 'all' && splitOf(question.question_id) !== split) continue
      if (wanted && !wanted(question.question_id)) continue
      out.push(question)
    }
    return out
  }
  const rows = locomoSplit(locomoQuestions(JSON.parse(fs.readFileSync(file, 'utf8'))), split)
  return wanted ? rows.filter((r) => wanted(r.question_id)) : rows
}

// LoCoMo 同一段对话的题共用一份库；LongMemEval 每题自己的历史，一题一份
export const storeKeyOf = (dataset, question) => dataset === 'locomo' ? String(question.question_id).replace(/-\d+$/, '') : String(question.question_id)

// ---------- 建库 ----------
// 写库时钟由 writeQuestionStore 固定（每条经历递增 1 ms）。经历 id 的 4 位随机后缀这里换成按时间算的固定值，
// 同一份数据重建出来的库和材料逐字节相同。README 那轮的库用的是 Math.random 后缀，所以从头重建的材料
// 只在这 4 位上跟冻结材料不同（见 normalizeExperienceIds）。
export function deterministicExperienceId({ now, attempt }) {
  const digest = createHash('sha256').update(`${now.getTime()}:${attempt}`).digest()
  let suffix = ''
  for (let i = 0; i < 4; i++) suffix += (digest[i] % 36).toString(36)
  return 'exp_' + now.getTime().toString(36) + suffix
}

export function normalizeExperienceIds(text) {
  return String(text).replace(/exp_([0-9a-z]{8})[0-9a-z]{0,4}(?![0-9a-z])/g, 'exp_$1')
}

// 库目录 <stores>/<key>/memory 已经在就沿用（先写进临时目录再改名，半截的库不会留在正式位置）
export function ensureStore(dataset, question, storesRoot) {
  const key = storeKeyOf(dataset, question)
  const dir = path.join(storesRoot, key)
  const memoryDir = path.join(dir, 'memory')
  if (fs.existsSync(memoryDir)) {
    // 沿用已有的库：看 store.json 是不是本工具按现在的设置建的。没有 store.json（比如当时那批库）或设置不同，交给调用方提醒
    const marker = path.join(dir, 'store.json')
    if (!fs.existsSync(marker)) return { memoryDir, built: false, reuse: 'unmarked' }
    let m = null
    try { m = JSON.parse(fs.readFileSync(marker, 'utf8')) } catch { m = null }
    const same = m && m.ids === 'deterministic-v1' && JSON.stringify(m.options) === JSON.stringify(E2E_STORE_OPTIONS)
    return { memoryDir, built: false, reuse: same ? 'same' : 'different' }
  }
  const tmp = path.join(storesRoot, `.${key}.tmp-${process.pid}`)
  fs.rmSync(tmp, { recursive: true, force: true })
  const { docs } = buildCorpus(question)
  const saved = exp.internals.newExperienceId
  exp.internals.newExperienceId = deterministicExperienceId
  let store
  try { store = writeQuestionStore(question, docs, tmp, E2E_STORE_OPTIONS) } finally { exp.internals.newExperienceId = saved }
  fs.writeFileSync(path.join(tmp, 'store.json'), JSON.stringify({ key, experiences: store.experiences, options: E2E_STORE_OPTIONS, ids: 'deterministic-v1' }) + '\n')
  fs.renameSync(tmp, dir)
  return { memoryDir, built: true }
}

// ---------- 两种材料 ----------
export function searchMaterial(memoryDir, question, options = {}) {
  const { limit, maxChars, note, packing } = { ...SEARCH_DEFAULTS, ...options }
  const r = searchRows(searchInputRows(memoryDir), question.question, { limit, maxChars, lang: 'en', noteVariant: note, packing })
  const shown = r.items.map((it) => ({
    rank: it.rank, episode: it.episode,
    records: it.records.map((x) => ({ id: x.id, truncated: !!x.truncated, chars: x.fields.reduce((s, f) => s + [...f.text].length, 0) })),
    omitted: it.omitted.length
  }))
  return { question_id: question.question_id, text: r.text, meta: { status: r.status, moreGroups: r.moreGroups, shown } }
}

// BM25 基线：每段会话的 user 轮用空格连起来当一篇，跟主动查询档同一套分词和打分；同分按会话原顺序
export function bm25Material(question, k = 10) {
  const texts = question.haystack_sessions.map((turns) => turns.filter((t) => t.role === 'user').map((t) => String(t.content ?? '')).join(' '))
  const scores = bm25Scores(buildIndex(texts), tokensOf(variantsOf(question.question).join(' ')))
  const order = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.i)
  return { question_id: question.question_id, sessions: order.slice(0, k).map((i) => String(question.haystack_session_ids[i])) }
}

export async function writeMaterials({ dataset, data, split = 'all', arm, out, stores = null, k = 10, limit, maxChars, note, packing, log = () => {} }) {
  if (!out) throw new Error('缺 --out')
  if (fs.existsSync(out)) throw new Error(`输出已存在，不覆盖：${out}`)
  if (arm !== 'search' && arm !== 'bm25') throw new Error('--arm 只能是 search 或 bm25')
  if (arm === 'search' && !stores) throw new Error('search 臂要 --stores（建库目录；已有的库会沿用）')
  const questions = await loadQuestions(dataset, data, { split })
  if (!questions.length) throw new Error('选中的题是 0 道')
  if (stores) fs.mkdirSync(stores, { recursive: true })
  const lines = []
  let built = 0
  const reuse = { unmarked: 0, different: 0 }
  for (const question of questions) {
    if (arm === 'bm25') { lines.push(JSON.stringify(bm25Material(question, k))); continue }
    const store = ensureStore(dataset, question, stores)
    if (store.built) built++
    else if (store.reuse in reuse) reuse[store.reuse]++
    lines.push(JSON.stringify(searchMaterial(store.memoryDir, question, { limit, maxChars, note, packing })))
    if (lines.length % 50 === 0) log(`材料 ${lines.length}/${questions.length}`)
  }
  if (reuse.different) log(`注意：沿用的库里有 ${reuse.different} 个跟现在的建库设置不同（store.json 对不上），材料可能跟从头建的不一样`)
  if (reuse.unmarked) log(`注意：沿用的库里有 ${reuse.unmarked} 个没有 store.json，不是这个工具建的，经历 id 后缀可能跟从头建的不同`)
  const body = lines.join('\n') + '\n'
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
  const tmp = `${out}.tmp-${process.pid}`
  fs.writeFileSync(tmp, body)
  fs.renameSync(tmp, out)
  return { questions: questions.length, built, reuse, sha256: sha256(body), normalizedSha256: arm === 'search' ? sha256(normalizeExperienceIds(body)) : null }
}
