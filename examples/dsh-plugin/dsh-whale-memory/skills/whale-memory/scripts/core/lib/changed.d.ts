/** 找出「后来改过想法」的经历；没改过或超出天数的不会出现 */
/** 全量视图（includeSealed + reason）里封存的那条带 sealed: true */
export function changedSince(dir: string, options?: { days?: number; limit?: number; now?: number; includeSealed?: boolean; reason?: string }): Array<{ id: string; day: string; then: string; now: string; at: number; daysAgo: number; sealed?: true }>
/** 渲染成给模型看的一段话；没有就返回空串 */
/** 带 sealed 标记的项默认不渲染；includeSealed: true 才放进去 */
export function renderChanged(items: Array<Record<string, unknown>>, options?: { lang?: 'zh' | 'en'; includeSealed?: boolean }): string
