import type { Experience, recall } from './self-experience.js'
/** 只读视图：不支持全量读取（includeSealed 只能缺省或 false，传 true 会抛错） */
export type RecallOptions = Omit<NonNullable<Parameters<typeof recall>[2]>, 'includeSealed' | 'reason'> & { includeSealed?: false }
export interface RecallTrace {
  ranker: NonNullable<RecallOptions['ranker']>
  mode: NonNullable<RecallOptions['mode']>
  gate: NonNullable<RecallOptions['gate']>
  visible: number
  counts: { noOverlap: number; belowGate: number; cutByLimit: number }
  nearMisses: { id: string; day: string; reason: 'below-cover' | 'below-overlap' | 'cut-by-limit' | 'hybrid-rejected'; cover: number; matched: string[]; required: number; score: number }[]
}
export function explainRecall(dir: string, query: string, opts?: RecallOptions & { maxNearMisses?: number }): { hits: Experience[]; trace: RecallTrace }
