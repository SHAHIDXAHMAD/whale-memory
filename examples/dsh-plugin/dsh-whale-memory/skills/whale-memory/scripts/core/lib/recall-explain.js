import { recall } from './self-experience.js'
import { readOnlyOptions } from './recall-view.js'
import { withConsistentRead } from './consistent-read.js'

export function explainRecall(dir, query, opts = {}) {
  const options = readOnlyOptions(opts)
  const { mode = 'strict', gate = 'cover', maxNearMisses = 10 } = options
  const ranker = options.ranker ?? 'literal'
  const literal = ranker === 'literal'
  // 审23-阻断1：整个解释共用一次一致读。两次 recall（混合召回时）读的是同一个快照；
  // 每次尝试的统计各自收集，核验通过、交出来的那一次才算数，作废那次的统计不会混进 visible / counts / nearMisses。
  const { hits, measures } = withConsistentRead(dir, () => {
    const attempt = []
    const onMeasure = m => attempt.push(m)
    const found = recall(dir, query, literal ? { ...options, onMeasure } : options)
    if (!literal) recall(dir, query, { ...options, ranker: 'literal', onMeasure })
    return { hits: found, measures: attempt }
  })
  const ids = new Set(hits.map(r => r.id))
  const counts = { noOverlap: 0, belowGate: 0, cutByLimit: 0 }
  const nearMisses = []
  for (const { id, day, at, matched, cover, score, required, passes } of measures) {
    if (ids.has(id)) continue
    const cut = literal && passes
    if (cut) counts.cutByLimit++
    else if (!matched.length) counts.noOverlap++
    else counts.belowGate++
    if (!matched.length) continue
    const reason = !literal ? 'hybrid-rejected' : cut ? 'cut-by-limit'
      : matched.length < required ? 'below-overlap' : 'below-cover'
    nearMisses.push({ id, day, at, reason, cover, matched, required, score })
  }
  nearMisses.sort((a, b) => b.score - a.score || String(b.at).localeCompare(String(a.at)) || a.id.localeCompare(b.id))
  return { hits, trace: { ranker, mode, gate, visible: measures.length, counts,
    nearMisses: nearMisses.slice(0, Math.max(0, maxNearMisses)).map(({ at, ...m }) => m) } }
}
