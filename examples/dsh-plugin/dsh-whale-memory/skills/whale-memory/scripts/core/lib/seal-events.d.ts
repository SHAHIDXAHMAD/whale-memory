export type SealAction = 'seal' | 'unseal'

export const ACTIONS: Set<SealAction>

export interface SealEvent {
  id: string
  at: string
  day: string
  action: SealAction
  note: string
}

export interface SealedInfo {
  at: string
  day: string
  note: string
}

export function eventsFile(memDir: string): string
/** 同一把锁里重读 → 判断 → 追加；已是这个状态就 noop，不写第二条 */
/** keys：这条经历的其他身份（旧 id）；initial：行内旧式封存标记。按这些键上最晚的动作判断是不是 noop */
export function decide(memDir: string, opts: { id: string; action: SealAction; note?: string; dryRun?: boolean; keys?: string[]; initial?: boolean }, lockOpts?: Record<string, unknown>):
  | { ok: true; noop: false; id: string; at: string; action: SealAction; note: string }
  | { ok: true; noop: false; action: SealAction; dryRun: true }
  | { ok: true; noop: true; action: SealAction }
export function readAll(memDir: string): { rows: SealEvent[]; bad: number }
/** 现在（或截至 until）仍封存着的经历；strict 时坏行会抛 SEAL_EVENTS_CORRUPT */
export function sealedByExp(memDir: string, opts?: { until?: number | null; strict?: boolean }): Map<string, SealedInfo>
/** 同 sealedByExp，但输入是已经读出的 { rows, bad }（不碰文件）；strict 时坏行同样抛 */
export function sealedFrom(read: { rows: SealEvent[]; bad: number }, opts?: { until?: number | null; strict?: boolean }): Map<string, SealedInfo>
/** 一行算不算合格的封存事件（文件与 SQLite 同一条判据） */
export function isValid(row: unknown): boolean
/** 规范的经历 id：非空字符串、前后没有空白（读写共用） */
export function validId(id: unknown): boolean
/** 每个键上的最后一次动作（含解封，带日志序号）；按完整身份重放封存状态用 */
export function lastActions(read: { rows: SealEvent[]; bad: number }, opts?: { until?: number | null; strict?: boolean }): Map<string, { action: SealAction; seq: number; at: string; day: string; note: string }>
export function lastActionsByExp(memDir: string, opts?: { until?: number | null; strict?: boolean }): Map<string, { action: SealAction; seq: number; at: string; day: string; note: string }>
/** 造一行但**不落盘**（S4：写路径切 sqlite 时，JSONL 与库存同一行） */
export function buildRow(event: { id: string; action: SealAction; note?: string }): SealEvent
/** 追加一行**已经造好**的事件（双写用） */
export function appendRow(memDir: string, row: SealEvent, opts?: { timeoutMs?: number }): SealEvent
export const internals: { FILE: string }
