import test from 'node:test'
import assert from 'node:assert/strict'
import { selfExperience as memory, imagined } from '../packages/core/index.js'
import { safeRemove, tmpDir } from './_safety.mjs'

// 同一天复跑也能区分当时、后来和今天。写入时间由库读取系统时钟生成。
function storyClock(t) {
  const RealDate = Date
  let now = RealDate.now()
  t.after(() => { globalThis.Date = RealDate })
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  return (iso) => { now = RealDate.parse(iso) }
}

test('守灯人 · 改意保留原文，回看只读到当时，今天的封存也挡住过去', (t) => {
  const dir = tmpDir('whale-lighthouse-')
  t.after(() => safeRemove(dir))
  const setTime = storyClock(t)
  const text = '我看见灯塔里的灯亮了一整夜。'
  const first = '我以为守灯人怕黑。'
  const second = '现在觉得，她是在给晚归的船留灯。'
  const third = '我发现，守灯人也可能怕黑。'

  setTime('2026-11-14T20:14:00+08:00')
  const { id } = memory.addExperience(dir, { text, thought: first })
  setTime('2026-11-16T09:03:00+08:00')
  assert.equal(memory.reviseExperience(dir, { id, thought: second }).ok, true)
  setTime('2026-11-18T12:00:00+08:00')
  assert.equal(memory.reviseExperience(dir, { id, thought: third }).ok, true)

  const before = { asOf: '2026-11-15T23:59:59+08:00' }
  const between = { asOf: '2026-11-17T23:59:59+08:00' }
  function checkView(options, later) {
    const view = memory.currentView(dir, id, options)
    assert.equal(view.then.text, text)
    assert.equal(view.then.thought, first)
    assert.deepEqual(view.later.map((note) => note.thought), later)
  }
  checkView({}, [second, third])
  checkView(before, [])
  checkView(between, [second])

  setTime('2026-11-19T12:00:00+08:00')
  assert.equal(memory.setSealed(dir, { id, sealed: true }).ok, true)
  assert.equal(memory.currentView(dir, id), null)
  assert.equal(memory.currentView(dir, id, before), null)
  assert.equal(memory.setSealed(dir, { id, sealed: false }).ok, true)
  checkView(before, [])
  checkView({}, [second, third])
})

test('守灯人 · 想去灯塔的愿望只收入想象，不能当成经历写回', (t) => {
  const dir = tmpDir('whale-imagined-')
  t.after(() => safeRemove(dir))
  const setTime = storyClock(t)
  setTime('2026-11-19T18:00:00+08:00')
  const chatKey = 'local:owner'
  const text = '明年想去看那座灯塔。'
  assert.equal(imagined.leaveImagined(dir, { chatKey, text }).ok, true)
  const { items } = imagined.listImagined(dir, { chatKey })
  assert.deepEqual(items.map((item) => item.text), [text])
  assert.equal(items[0].imagined, true)
  assert.throws(() => memory.addExperience(dir, items[0]), { code: 'IMAGINED_NOT_EXPERIENCE' })
  assert.deepEqual(memory.loadAll(dir), [])
})
