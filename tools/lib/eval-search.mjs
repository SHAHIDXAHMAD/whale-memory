// 评测里的 search 排序：主动查询档的检索核心（search-core.js 的 rankAll）在评测库上的名次。
// 取行、筛行、投影跟真库入口 searchMemory（packages/core/lib/memory-search.js）一致，再交给 rankAll，
// 取装填之前的组名次（只含正分组）。不装填、不渲染，名次不受 limit、maxChars 影响。只读，不调模型，不联网。
import { sourcedVisibleRows } from '../../packages/core/lib/memory-layers.js'
import { laterNoteHasContent, projectRecord, rankAll } from '../../packages/core/lib/search-core.js'

// search 臂写库的开关：按会话分组要 episode；时间写成 ISO，跟主动查询档实测时用的库一样
export const SEARCH_STORE_OPTIONS = Object.freeze({ isoDates: true, episode: true })

const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))

// eligible、projectRow 照抄自 packages/core/lib/memory-search.js（那边没有导出）。那边改了，这里要跟着改；
// tests/eval-search.test.mjs 拿 searchMemory 的实际交付对照名次，两边对不上会红。
function eligible(row) {
  if (row.legacy || typeof row.id !== 'string' || row.id === '' || row.formerId) return false
  if (row.chatKey !== undefined && row.chatKey !== null && typeof row.chatKey !== 'string') return false
  return projectRecord(row).hasContent
}

function projectRow(row) {
  const then = row.then || {}
  const { quote } = then
  return {
    id: row.id, source: row.source, chatKey: row.chatKey, at: row.at,
    then: { text: then.text, scene: then.scene, thought: then.thought, feeling: then.feeling,
      quote: quote && { text: quote.text, source: quote.source }, state: then.state },
    later: (Array.isArray(row.later) ? row.later : [])
      .filter((note) => plainObject(note) && laterNoteHasContent(note))
      .map(({ at, thought, feeling }) => ({ at, thought, feeling }))
  }
}

// 评测库只装一段对话，可见性判断全放行；asOf 不设，跟 searchMemory 的默认一样。
// searchInputRows 是交给检索核心的行（端到端评测 tools/lib/e2e-materials.mjs 也用它渲染材料）
export function searchInputRows(memoryDir) {
  return sourcedVisibleRows(memoryDir, { asOf: null, backend: 'file', allows: () => true, keep: eligible }).map(projectRow)
}

export function searchRank(memoryDir, query) {
  const rows = searchInputRows(memoryDir)
  return { rows, rank: rankAll(rows, query) }
}

// 组名次按顺序换成文档下标，同一篇只记第一次。docOf(group, rows) 给出这一组对应的文档下标
export function searchDocRanking(memoryDir, query, docOf) {
  const { rows, rank } = searchRank(memoryDir, query)
  const seen = new Set()
  const ranking = []
  for (const groupIndex of rank.ranking) {
    const doc = docOf(rank.groups[groupIndex], rows)
    if (!seen.has(doc)) {
      seen.add(doc)
      ranking.push(doc)
    }
  }
  return ranking
}

// 按会话分组的库：组的 episode（episodeNumber 写进去的 sNNN）定是哪篇会话，不看会被改成 noans 的文档 id；
// 组里每条经历在写库清单（idToDoc）里也必须落在这一篇，对不上就报错
export function episodeDocOf(episodeToDoc, idToDoc) {
  return (group, rows) => {
    const doc = group.episode === null ? undefined : episodeToDoc.get(group.episode)
    if (doc === undefined) throw new Error(`search 排出的组没有认得的会话序号：${JSON.stringify(group.episode)}`)
    for (const rowIndex of group.rowIndexes) {
      const id = rows[rowIndex].id
      if (idToDoc.get(id) !== doc) throw new Error(`search 的组 ${group.episode} 里有经历不属于这篇会话：${id}`)
    }
    return doc
  }
}

// 不分组的库（pa-mem-bench 的事实没有 episode）：每条经历自成一组
export function singleRowDocOf(idToDoc) {
  return (group, rows) => {
    if (group.episode !== null || group.rowIndexes.length !== 1) {
      throw new Error(`search 的组应该只有一条经历、没有 episode：${JSON.stringify(group.episode)}，${group.rowIndexes.length} 条`)
    }
    const id = rows[group.rowIndexes[0]].id
    const doc = idToDoc.get(id)
    if (doc === undefined) throw new Error(`search 排出了未知经历 id：${id}`)
    return doc
  }
}
