/** 旧格式记录（没有 id）的 id：时间 + 正文指纹 */
export function legacyId(row: Record<string, unknown>): string
/** 0.10.0 之前的旧 id：只到分钟，没有 at 时为空串 */
export function preV010Id(row: Record<string, unknown>): string
/** 墓碑里记下的共用旧 id（这些旧 id 上的事件不归任何人） */
export function ambiguousLegacyIds(dir: string): Set<string>
/** 一行原始记录的身份（两种格式都保留行内旧式 sealed）；没有正文返回 null */
export function identityOf(row: unknown): { id: string; formerId: string; sealed: boolean } | null
/** 按 owners / explicit 规则认领旧 id，再剔掉墓碑歧义名单 */
export function claimIdentities(list: Array<{ id: string; formerId: string; sealed: boolean }>, ambiguous?: Set<string>): Array<{ id: string; formerId: string; sealed: boolean }>
/** 原始记录行 → 身份列表；formerId 只留能安全认领的，sealed 是行内旧式封存标记 */
export function identityRows(rows: unknown[], ambiguous?: Set<string>): Array<{ id: string; formerId: string; sealed: boolean }>
/** 读经历文件里每条经历的身份，逐行只留身份（不暂存正文）；有坏行或想象抽屉的行抛 EXPERIENCE_CORRUPT，文件读不出来抛 EXPERIENCE_UNREADABLE */
export function readIdentities(dir: string, opts?: { skipBad?: boolean }): Array<{ id: string; formerId: string; sealed: boolean }>
