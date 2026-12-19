export const SEALED_REASON_REQUIRED: 'SEALED_REASON_REQUIRED'
export const SEALED_FLAG_INVALID: 'SEALED_FLAG_INVALID'
export type SealedViewOptions =
  | { includeSealed?: false; reason?: string }
  | { includeSealed: true; reason: string }
export type ViewShape = 'experiences' | 'experience' | 'eventRows' | 'eventLog' | 'eventMap' | 'linkRows' | 'linkLog' | 'linkMap' | 'facts' | 'factList' | 'factLog'

export interface ViewInternal {
  actions?: Map<string, { action: string; seq: number }> | (() => Map<string, { action: string; seq: number }> | null) | null
  /** identity.js 的统一身份表；不给就由 IO 层读取 */
  table?: any
  allowSealCorrupt?: boolean
}
export interface View {
  identityState: any
  hidesId(id: unknown): boolean
  hidesRow(row: unknown): boolean
  hiddenRef(id: unknown): boolean
  hide(row: { id?: string; formerId?: string }): void
  apply<T>(kind: 'experience', value: T): T | null
  apply<T>(kind: Exclude<ViewShape, 'experience'>, value: T): T
  experiences<T>(rows: T[], opts?: { closeDependents?: boolean }): T[]
}
export function sealedSwitch(value: unknown): boolean
export function wantsFullView(opts?: { includeSealed?: unknown; reason?: unknown } | null): boolean
export function publicViewOptions(opts?: Record<string, unknown> | null): { includeSealed: unknown; reason: unknown }
export function assertSealReadable(dir: string): void
export function notFoundMessage(id: string): string
export function openView(dir: string, internal?: ViewInternal): View
export function readView<T>(dir: string, read: () => T, opts?: { includeSealed?: unknown; reason?: unknown; kind?: ViewShape }, internal?: ViewInternal): T
export function dropMarked<T>(rows: T[], opts?: { also?: unknown[] }): T[]
