import type { SearchIndexDocument } from './search-tokens.js'

export type SearchFieldKind = 'text' | 'scene' | 'thought' | 'feeling' | 'quote' | 'quoteSource' | 'laterThought' | 'laterFeeling'

export interface SearchField {
  kind: SearchFieldKind
  text: string
  laterIndex?: number
  laterAt?: string | null
}

export interface ProjectedRecord {
  hasContent: boolean
  fields: SearchField[]
  meta: {
    id: string
    source: string
    episode: string | null
    /** 合法 state.at 或顶层 at 的原字符串；不转换为其他时区。 */
    when: string | null
    speaker: 'user' | 'assistant' | null
    turn: string | null
  }
}

export interface ScoreTextsResult {
  keys: string[]
  legacyQuery: boolean
  docs: SearchIndexDocument[]
  df: Map<string, number>
  legacyDf: Map<string, number>
  n: number
  avgdl: number
  scores: number[]
}

export interface RankedGroup {
  episode: string | null
  rowIndexes: number[]
  tf: Map<string, number>
  legacyTf: Map<string, number>
  len: number
  score: number
}

export interface RankAllResult {
  keys: string[]
  legacyQuery: boolean
  groups: RankedGroup[]
  df: Map<string, number>
  legacyDf: Map<string, number>
  n: number
  avgdl: number
  /** groups 的下标；包含全部正分组，不受 searchRows 的 limit 截断。 */
  ranking: number[]
}

export interface SearchOutputRecord {
  id: string
  when: string | null
  truncated?: true
  fields: SearchField[]
}

export interface SearchItem {
  /** 相关性名次，1 最相关。items 本身按时间从旧到新排，要按相关性取用就按 rank 升序排。 */
  rank: number
  score: number
  cover: number | null
  from: string | null
  to: string | null
  episode: string | null
  records: SearchOutputRecord[]
  omitted: string[]
}

export interface SearchRowsResult {
  status: 'none' | 'ok' | 'partial'
  text: string
  moreGroups: number
  /** 跟 text 同序：按时间从旧到新，不是按相关性。相关性名次见每项的 rank。 */
  items: SearchItem[]
}

/** 一条后记有没有可交付的字段（跟 projectRecord 同一套判断）。 */
export function laterNoteHasContent(note: any): boolean
export function projectRecord(row: any): ProjectedRecord
export function scoreTexts(texts: string[], query: string): ScoreTextsResult
export function rankAll(rows: any[], query: string): RankAllResult
export function searchRows(rows: any[], query: string, options?: {
  limit?: number
  maxChars?: number | null
  packing?: 'v2' | 'top1whole'
} & (
  | { lang?: 'zh' | 'en', noteVariant?: 'A' | 'B' }
  | { lang: 'en', noteVariant: 'N1' }
)): SearchRowsResult
