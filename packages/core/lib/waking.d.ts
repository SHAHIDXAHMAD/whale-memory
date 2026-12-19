/**
 * strict: true（显式读取）时读不出来照实抛（比如 SEAL_EVENTS_CORRUPT）；
 * 不传（自动醒来）时保持空白，但把错误交给 onError——契约 §3.2-7 的明确例外
 */
export function buildWakingBlock(dataDir: string, chatKey: string, opts?: { now?: Date; allowGroup?: boolean; lang?: 'zh' | 'en'; strict?: boolean; onError?: (error: Error & { code?: string }) => void }): string
export function consumeWaking(dataDir: string, chatKey: string, opts?: { now?: Date; allowGroup?: boolean }): boolean
export function leaveNote(dataDir: string, text: string): { at: string; day: string; text: string }
export function isPrivateKey(chatKey: string): boolean