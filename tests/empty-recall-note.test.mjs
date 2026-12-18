// MCP 查空时的提示：跟着 lang 走；只说「这次」没找到，可以说不确定、请对方补充，但不要编。
// 文案逐字锁住：英文那句是 LongMemEval 端到端实验里比过四种写法后选的。
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTools } from '../packages/core/bin/whale-memory-mcp.mjs'
import { addExperience } from '../packages/core/lib/self-experience.js'
import { tmpDir, safeRemove } from './_safety.mjs'

const tool = (dir, lang, name) => buildTools({ mem: dir, data: dir, lang }).find(x => x.name === name)
const EMPTY = {
  zh: '这次没有找到相关的经历。可以说不确定，或者请对方补充，但不要编造。',
  en: "This search found no matching experiences. You can say you're unsure or ask for more context. Don't invent details."
}
const CANDIDATES_ONLY = {
  zh: '这次没有确认匹配的经历。候选只是字面相关，先核对原文再用，不要编造细节。',
  en: "This search found no confirmed matches. The candidates only share wording; check their sources before using them. Don't invent details."
}
const MEMORY = { zh: '下午去河边看了灯塔，风很大。', en: 'I went to the lighthouse by the river this afternoon; it was windy.' }
const HIT = { zh: '灯塔', en: 'lighthouse' }
const UNRELATED = { zh: '音乐会的门票', en: 'concert tickets' }
// 跟记忆有一个词字面相关、但过不了门禁的问法：会产生候选，没有正式命中
const NEAR = { zh: '灯塔守护人养的猫叫什么', en: 'What is the name of the lighthouse keeper cat?' }

function store(t) {
  const dir = tmpDir()
  t.after(() => safeRemove(dir))
  addExperience(dir, { text: MEMORY.zh })
  addExperience(dir, { text: MEMORY.en })
  return dir
}

test('memory_recall 查空：note 按 lang 给，没给 lang 时走中文', t => {
  const dir = store(t)
  for (const lang of ['zh', 'en']) {
    const res = tool(dir, lang, 'memory_recall').run({ query: UNRELATED[lang] })
    assert.deepEqual(res.items, [], lang)
    assert.equal(res.note, EMPTY[lang])
  }
  assert.equal(tool(dir, undefined, 'memory_recall').run({ query: UNRELATED.zh }).note, EMPTY.zh)
})

test('memory_recall 有结果时不带 note；limit: 0 时也不说没找到', t => {
  const dir = store(t)
  for (const lang of ['zh', 'en']) {
    const recall = tool(dir, lang, 'memory_recall')
    const hit = recall.run({ query: HIT[lang] })
    assert.ok(hit.items.length >= 1, lang)
    assert.equal('note' in hit, false, lang)
    // 同一个一定能命中的问法，只把条数设成 0：这是调用方要零条，不是没找到
    const zero = recall.run({ query: HIT[lang], limit: 0 })
    assert.deepEqual(zero.items, [], lang)
    assert.equal('note' in zero, false, lang)
  }
})

test('memory_recall 带候选：有命中不带 note；只有候选时提示先核对；都没有时说没找到', t => {
  const dir = store(t)
  for (const lang of ['zh', 'en']) {
    const recall = tool(dir, lang, 'memory_recall')
    const hit = recall.run({ query: HIT[lang], candidates: true })
    assert.ok(hit.items.length >= 1, lang)
    assert.equal('note' in hit, false, lang)

    const near = recall.run({ query: NEAR[lang], candidates: true })
    assert.deepEqual(near.items, [], lang)
    assert.ok(near.candidates.length >= 1, lang)
    assert.equal(near.note, CANDIDATES_ONLY[lang])
    assert.equal(typeof near.candidateNote, 'string', lang)

    const none = recall.run({ query: UNRELATED[lang], candidates: true })
    assert.deepEqual(none.items, [], lang)
    assert.deepEqual(none.candidates, [], lang)
    assert.equal(none.note, EMPTY[lang])
    assert.equal('candidateNote' in none, false, lang)

    // limit: 0 加上候选：正式结果要零条，所以不说没找到；候选照样给，照样要核对
    const zero = recall.run({ query: NEAR[lang], candidates: true, limit: 0 })
    assert.deepEqual(zero.items, [], lang)
    assert.equal('note' in zero, false, lang)
    assert.ok(zero.candidates.length >= 1, lang)
    assert.match(zero.candidateNote, /memory_read/)
  }
})

test('memory_waking 今天已经醒来过：note 按 lang 给，没给 lang 时走中文', t => {
  const expected = {
    zh: '今天已经醒来过了，或者没有要提醒的。',
    en: 'You have already woken up today, or there is nothing to remind you of.'
  }
  for (const lang of ['zh', 'en', undefined]) {
    const dir = tmpDir()
    t.after(() => safeRemove(dir))
    const waking = tool(dir, lang, 'memory_waking')
    const first = waking.run({})
    assert.equal(typeof first.block, 'string')
    assert.ok(first.block.trim().length > 0, `${lang}：第一次醒来有内容`)
    assert.equal('note' in first, false, String(lang))
    const again = waking.run({ peek: true })
    assert.equal(again.block, '', String(lang))
    assert.equal(again.note, expected[lang ?? 'zh'])
  }
})
