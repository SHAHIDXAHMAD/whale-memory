import { readLayers } from './memory-layers.js'
import { recallDual } from './dual-recall.js'
import { isPrivateKey } from './waking.js'
import { withConsistentReadAsync } from './consistent-read.js'
import { joinLines } from './stored-lines.js'

const DAY = 86400000

// One controller per authenticated conversation. The host supplies the scope
// and invokes this hook on incoming turns or wake events, before building context.
export function createActiveMemory(dir, { chatKey, allows, port, embed, now = Date.now }) {
  if (typeof allows !== 'function') throw Error('a host visibility predicate is required')
  const seen = new Map()
  let lastWakeId = null
  let latestTurn = -1
  return async function onEvent({ turn, trigger, text = '', context = '' }) {
    const quiet = reason => ({ block: '', reason })
    if (!isPrivateKey(chatKey)) return quiet('not-private')
    if (!['wake', 'message'].includes(trigger)) throw Error('unknown memory trigger')
    if (!Number.isSafeInteger(turn) || turn < 0) throw Error('turn must be a nonnegative integer')
    if (turn <= latestTurn) return quiet('already-processed')
    const options = { allows, port, embed, context, deep: false }
    // 重试期间只读 seen / lastWakeId，不推进轮次。核验通过后才统一提交一次。
    const planned = await withConsistentReadAsync(dir, async () => {
      const time = now()
      const visibleSeen = new Map()
      for (const [id, at] of seen) if (time - at < DAY) visibleSeen.set(id, at)
      let item
      if (trigger === 'wake') {
        const open = readLayers(dir, { ...options, layer: 'working' })
        const start = open.findIndex(r => r.id === lastWakeId) + 1
        const row = open.slice(start).concat(open.slice(0, start)).find(r => !visibleSeen.has(r.id))
        if (row) item = { id: row.id, layer: 'working', passage: row.fields[0] }
      } else {
        const hit = (await recallDual(dir, text, options)).items[0]
        if (hit) item = { id: hit.id, layer: hit.layer, passage: hit.passages[0] }
      }
      if (!item || visibleSeen.has(item.id)) return { result: quiet('nothing-due'), seen: visibleSeen, time }
      const row = readLayers(dir, { ...options, layer: item.layer }).find(r => r.id === item.id)
      if (!row?.fields.some(f => f.source === item.passage.source && f.text.includes(item.passage.text))) {
        return { result: quiet('no-longer-open'), seen: visibleSeen, time }
      }
      const labels = {
        working: '我先前记下的未完事项', episodic: '相关经历的原文', reflective: '我记录过的想法或感受',
        then: '我当时记下的想法或感受', later: '我后来记下的想法或感受'
      }
      const result = { block: joinLines([labels[item.layer] + '：' + item.passage.text]), id: item.id, source: item.passage.source,
        layer: item.layer, reason: item.layer === 'working' ? 'open-item' : 'related-passage' }
      return { result, item, seen: visibleSeen, time }
    }, { retry: trigger === 'wake' })
    // 另一个异步轮次先完成时，旧轮次不能倒着覆盖新状态。
    if (turn <= latestTurn) return quiet('superseded')
    latestTurn = turn
    seen.clear()
    for (const [id, at] of planned.seen) seen.set(id, at)
    if (planned.item) {
      seen.set(planned.item.id, planned.time)
      if (trigger === 'wake') lastWakeId = planned.item.id
    }
    return planned.result
  }
}
