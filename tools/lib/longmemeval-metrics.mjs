// LongMemEval 会话级召回指标。
//
// 公式逐字移植自 LongMemEval 的 src/retrieval/eval_utils.py
// （本工作区参考副本：ref/longmemeval/eval_utils.py，MIT License，
// Copyright (c) 2024 Di Wu）。完整许可见仓库 THIRD_PARTY_NOTICES.md。
// 排名是语料下标；correctDocs 和 corpusIds 都是会话 id。

export const LONGMEMEVAL_K = Object.freeze([1, 3, 5, 10, 30, 50])

export function dcg(relevances, k) {
  // 官方：relevances[0] + sum(relevances[1:] / log2(arange(2, size + 1)))
  // 因而第 1 位不折扣，第 i 位（从 1 开始数）除以 log2(i)。
  const values = relevances.slice(0, k)
  if (!values.length) return 0
  let score = values[0]
  for (let i = 1; i < values.length; i++) score += values[i] / Math.log2(i + 1)
  return score
}

export function ndcgAny(rankings, correctDocs, corpusIds, k = 10) {
  const correct = correctDocs instanceof Set ? correctDocs : new Set(correctDocs)
  const relevances = corpusIds.map(id => correct.has(id) ? 1 : 0)
  const actual = dcg(rankings.slice(0, k).map(index => relevances[index]), k)
  // 官方理想 DCG 用全语料相关度降序，不只取当前排名前 k 的相关度。
  const ideal = dcg([...relevances].sort((a, b) => b - a), k)
  return ideal === 0 ? 0 : actual / ideal
}

export function evaluateRetrieval(rankings, correctDocs, corpusIds, k = 10) {
  const correct = correctDocs instanceof Set ? correctDocs : new Set(correctDocs)
  const recalled = new Set(rankings.slice(0, k).map(index => corpusIds[index]))
  return {
    [`recall_any@${k}`]: Number([...correct].some(id => recalled.has(id))),
    [`recall_all@${k}`]: Number([...correct].every(id => recalled.has(id))),
    [`ndcg_any@${k}`]: ndcgAny(rankings, correct, corpusIds, k)
  }
}

export function emptyMetricSet() {
  return Object.fromEntries(LONGMEMEVAL_K.flatMap(k => [
    [`recall_any@${k}`, 0], [`recall_all@${k}`, 0], [`ndcg_any@${k}`, 0]
  ]))
}

// 只累加数值和样本数，不保存题目正文或大语料。
export function createMetricAccumulator() {
  return { n: 0, sums: emptyMetricSet(), byType: new Map() }
}

export function addMetrics(accumulator, questionType, metrics) {
  accumulator.n++
  accumulate(accumulator.sums, metrics)
  let bucket = accumulator.byType.get(questionType)
  if (!bucket) {
    bucket = { n: 0, sums: emptyMetricSet() }
    accumulator.byType.set(questionType, bucket)
  }
  bucket.n++
  accumulate(bucket.sums, metrics)
}

function accumulate(sums, metrics) {
  for (const key of Object.keys(sums)) sums[key] += metrics[key]
}

function finalizeBucket(bucket) {
  const out = { n: bucket.n }
  for (const [key, sum] of Object.entries(bucket.sums)) out[key] = bucket.n ? sum / bucket.n : null
  return out
}

export function finalizeMetrics(accumulator) {
  return {
    ...finalizeBucket(accumulator),
    byType: Object.fromEntries([...accumulator.byType.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([type, bucket]) => [type, finalizeBucket(bucket)]))
  }
}
