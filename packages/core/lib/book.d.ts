import type { AsOf } from './self-experience.js'

/** 人能读的 Markdown 自传：按章节分组，章节外按月份；封存的默认不收 */
/** 默认视图（0.43 起）：现在封存着的不收（asOf 也一样），也不说没收几件；includeSealed 必须同时给 reason */
export function renderBook(dir: string, opts?: { asOf?: AsOf; includeSealed?: boolean; reason?: string; title?: string; now?: Date }): string
