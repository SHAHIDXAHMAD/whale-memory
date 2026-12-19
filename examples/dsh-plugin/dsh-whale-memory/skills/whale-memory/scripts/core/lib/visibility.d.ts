/** includeSealed: true 却没给非空 reason 时抛出的错误码 */
export const SEALED_REASON_REQUIRED: 'SEALED_REASON_REQUIRED'
/** includeSealed 不是布尔值（比如字符串 'false'、1、对象、null）时抛出的错误码 */
export const SEALED_FLAG_INVALID: 'SEALED_FLAG_INVALID'

/**
 * 读取口的封存选项（0.43 起）。默认视图看不到现在封存着的经历（按时间回看也一样），
 * 指向它的引用、联想、属于它的事件都去掉。要看全量：includeSealed: true，同时给 reason（非空字符串），
 * 否则抛 SEALED_REASON_REQUIRED；includeSealed 只认布尔值，别的值抛 SEALED_FLAG_INVALID。
 */
export type SealedViewOptions =
  | { includeSealed?: false; reason?: string }
  | { includeSealed: true; reason: string }

export type ViewShape = 'experiences' | 'experience' | 'eventRows' | 'eventLog' | 'eventMap' | 'linkRows' | 'linkLog' | 'linkMap' | 'facts' | 'factList' | 'factLog'

export interface Identity { id: string; formerId: string; sealed: boolean }

/** 内部优化参数：只给库内部用，公开接口不透传 */
export interface ViewInternal {
  /** 同一次读里已经拿到的各键最后动作（seal-events.lastActions 的结果，或返回它的函数）；不给就现读 seal-events.jsonl（坏行抛 SEAL_EVENTS_CORRUPT） */
  actions?: Map<string, { action: string; seq: number }> | (() => Map<string, { action: string; seq: number }> | null) | null
  /** 现存经历的身份列表；不给就现读经历文件（有坏行抛 EXPERIENCE_CORRUPT） */
  identities?: Identity[] | null
  /** 备份用的后门：封存日志有坏行时不抛，按读得出的那些行算 */
  allowSealCorrupt?: boolean
}

export interface View {
  hidesId(id: unknown): boolean
  hidesRow(row: unknown): boolean
  hiddenRef(id: unknown): boolean
  hide(row: { id?: string; formerId?: string }): void
  apply<T>(kind: 'experience', value: T): T | null
  apply<T>(kind: Exclude<ViewShape, 'experience'>, value: T): T
  experiences<T>(rows: T[], opts?: { closeDependents?: boolean }): T[]
}

/** includeSealed 开关的唯一判断：undefined / false → false，true → true，别的值抛 SEALED_FLAG_INVALID */
export function sealedSwitch(value: unknown): boolean
/** includeSealed 为 true 时校验 reason；返回 true = 这次走全量视图 */
export function wantsFullView(opts?: { includeSealed?: unknown; reason?: unknown } | null): boolean
/** 公开读取接口只认 includeSealed / reason 两个选项 */
export function publicViewOptions(opts?: Record<string, unknown> | null): { includeSealed: unknown; reason: unknown }
/** 一条经历现在封不封存：它的当前 id、旧 id 上最晚的动作；一次都没有就看行内旧式标记 */
export function sealStateOf(actions: Map<string, { action: string; seq: number }>, identity: Identity): object | null
/** 隐藏身份集合：all（事件、事实按它判断）与 existing（剥引用按它判断） */
export function hiddenIdentities(actions: Map<string, { action: string; seq: number }>, identities: Identity[]): { all: Set<string>; existing: Set<string> }
/** 显式读取在业务性提前返回之前调：封存状态 / 身份读不出来就抛 */
export function assertSealReadable(dir: string): void
/** 面向模型 / 命令行的写入口用：给出的 id 里，是别名（旧 id 等，不是当前 id）而且指向默认视图看不见的经历的那些（这些会在回执里被解析成封存经历的当前 id） */
export function hiddenAmong(dir: string, ids: string[] | string): string[]
/** 和真的不存在时同一句「找不到这条经历」 */
export function notFoundMessage(id: string): string
/** 打开一次视图（内部用） */
export function openView(dir: string, internal?: ViewInternal): View
/** 读出记录那一刻的过滤入口：读、过滤、剥引用一次做完 */
export function readView<T>(dir: string, read: () => T, opts?: { includeSealed?: unknown; reason?: unknown; kind?: ViewShape }, internal?: ViewInternal): T
/** 纯函数的保险：带 sealed 标记的经历（和带 sealed 标记的指路指向的那条）丢掉，指向它们的引用、联想、via.seeds 剥掉（不读盘） */
export function dropMarked<T>(rows: T[], opts?: { also?: unknown[] }): T[]
