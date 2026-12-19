export interface ClassifiedExperienceRow {
  ok: true
  row: Record<string, unknown>
  cur: string
  raw: string
  inline: boolean
  v1: boolean
  legacy: boolean
  line?: number
}

export function readClassifiedRows(dir: string): { rows: ClassifiedExperienceRow[]; bad: number }
export function readClassifiedTombstones(dir: string): { rows: Array<Record<string, unknown>>; bad: number }
/** 读文件并调用 identity.js 的统一分类器建表；身份表形状见内部纯函数实现。 */
export function readIdentityTable(dir: string, opts?: { skipBad?: boolean; strictTombstones?: boolean }): any
export const internals: { FILE: string; TOMBSTONES: string }
