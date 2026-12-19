// 写下之前看一眼：最近几分钟里有没有记过相近的一条。
//
// 为什么要有：模型在一轮里可能把同一件事换着说法连记十几次（每次措辞都不同，所以不是传输层重发，
// 也不会被「同样参数连续失败」的循环保护碰到——这些调用每次都成功）。
//
// 只比字面，分不开「同一件事换个说法」和「同一句式写的另一件事」（虚构语料实测：给另一个人抽同一种签，
// 得分比好几条真正的重复还高）。所以这里只把最像的那条摆出来，让写的人自己判断；确实是另一件事、
// 或者就是想再记一次，带 confirm 再写一次就写进去，不问理由。门槛宁低勿高：误报的代价是多调一次，
// 漏报的代价是库里多一堆重复。
//
// 不碰的东西：封存了的经历不拿来比，也不露原文（封存日志有坏行、封存状态说不清时，整次跳过不比，照常写）；
// 撤回了的经历已经物理删掉，本来就读不到；想象抽屉的行在经历文件里按坏行处理，也读不到。
import { readLines } from './jsonl-stream.js'
import { isImaginedRow } from './imagined-mark.js'
import { classifyRow } from './identity.js'
import { inputError } from './write-receipt.js'

export const SIMILAR_DEFAULTS = Object.freeze({
  windowMs: 10 * 60 * 1000,   // 只看最近 10 分钟
  threshold: 0.30,            // Dice 系数；虚构语料实测：真重复的改写最低 0.36，几件真不同的事 0.17–0.32
  maxCompare: 50,             // 窗口里最多比最近的 50 条
  excerptChars: 80            // 摆出来的原文最多多少字
})

// 英文这类按词写的文字：字符二元组里 th、he、in 到处都是，两句毫不相干的话也能有 0.3，
// 所以拉丁字母按词切（去掉几个常见词尾，fixed / fixing / fix 算一个）；
// 中日韩这类不分词的文字按相邻两字切。
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'it', 'is', 'was', 'i', 'my', 'me', 'for', 'with', 'this', 'that', 'so', 'now', 'no', 'more', 'when', 'its', 'be', 'been', 'are', 'were', 'today', 'again', 'finally', 'just'])
function stem(w) {
  for (const end of ['ing', 'ed', 'ly', 'es', 's']) {
    if (w.length - end.length >= 3 && w.endsWith(end)) return w.slice(0, -end.length)
  }
  return w
}

function tokens(text) {
  const t = String(text || '').normalize('NFKC').toLowerCase()
  const out = new Set()
  for (const m of t.matchAll(/[\p{Script=Latin}\p{N}]+|[\p{L}]+/gu)) {
    const run = m[0]
    if (/^[\p{Script=Latin}\p{N}]+$/u.test(run)) {
      if (!STOP.has(run)) out.add('w:' + stem(run))
      continue
    }
    if (run.length === 1) { out.add(run); continue }
    for (let i = 0; i + 2 <= run.length; i++) out.add(run.slice(i, i + 2))
  }
  return out
}

/** 两段文字的相似度，0–1（Dice 系数：中日韩按相邻两字、拉丁字母按词）。有一边是空的就是 0。 */
export function textSimilarity(a, b) {
  const A = tokens(a)
  const B = tokens(b)
  if (!A.size || !B.size) return 0
  let both = 0
  for (const g of A) if (B.has(g)) both += 1
  return (2 * both) / (A.size + B.size)
}

/** 合并调用方给的选项；false 表示关掉（返回 null） */
export function similarOptions(opts) {
  if (opts === false) return null
  const o = { ...SIMILAR_DEFAULTS, ...(opts && typeof opts === 'object' ? opts : {}) }
  for (const k of ['windowMs', 'maxCompare', 'excerptChars']) {
    // 审23b-应改：非法的相近检查参数是输入错误，库层带 code
    if (!Number.isFinite(o[k]) || o[k] <= 0) throw inputError(k + ' must be a positive number（' + k + ' 必须是正数）')
  }
  if (!Number.isFinite(o.threshold) || o.threshold <= 0 || o.threshold > 1) throw inputError('threshold must be in (0, 1]（threshold 必须在 0 到 1 之间，不含 0）')
  return o
}

/**
 * 从候选里挑出和 text 最像、且过了门槛的那一条。
 * candidates：[{ id, at, day, text }]，已经去掉了封存的；导入顺序可能与时间不同。
 * 返回 { id, at, day, secondsAgo, score, excerpt } 或 null。
 */
export function pickSimilar(text, candidates, { now = new Date(), ...opts } = {}) {
  const o = similarOptions(opts)
  if (!o) return null
  const nowMs = now.getTime()
  const recent = candidates
    .filter((c) => {
      const t = Date.parse(c.at)
      return Number.isFinite(t) && t <= nowMs + 1000 && nowMs - t <= o.windowMs
    })
    // 先按实际时刻取最近的候选。同一时刻保留文件顺序，分数也相同时后写的优先。
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-o.maxCompare)
  let best = null
  for (const c of recent) {
    const score = textSimilarity(text, c.text)
    if (score < o.threshold) continue
    // 一样像就取更近的那条（后面的覆盖前面的）
    if (!best || score >= best.score) best = { c, score }
  }
  if (!best) return null
  const full = String(best.c.text || '')
  const chars = Array.from(full)
  return {
    id: best.c.id,
    at: best.c.at,
    day: best.c.day,
    secondsAgo: Math.max(0, Math.round((nowMs - Date.parse(best.c.at)) / 1000)),
    score: Math.round(best.score * 100) / 100,
    excerpt: chars.length > o.excerptChars ? chars.slice(0, o.excerptChars).join('') + '…' : full
  }
}

/**
 * 文件后端：逐行读经历文件，只留下窗口里的行（不整读文件，内存只跟窗口走）。
 * 坏行跳过（写路径的口径：坏行留给体检，不挡新的一条）。
 */
export function recentFromFile(fd, { now = new Date(), windowMs = SIMILAR_DEFAULTS.windowMs } = {}) {
  const from = now.getTime() - windowMs
  const out = []
  for (const line of readLines(fd)) {
    if (!line.text.trim()) continue
    let row
    try { row = JSON.parse(line.text) } catch { continue }
    if (!row || typeof row !== 'object' || isImaginedRow(row) || !classifyRow(row).ok || !row.id || !row.then || typeof row.then !== 'object') continue
    const t = Date.parse(row.at)
    if (!Number.isFinite(t) || t < from || t > now.getTime() + 1000) continue
    out.push({ id: String(row.id), at: String(row.at), day: String(row.day || ''), text: String(row.then.text || '') })
  }
  return out
}
