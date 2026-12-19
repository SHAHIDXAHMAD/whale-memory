export interface LatinTokenCache {
  stems: Map<string, Set<string>>
}

export interface LatinToken {
  key: string
  surface: string
  /** 原文 UTF-16 区间，含 start、不含 end。 */
  start: number
  end: number
  kind: 'ascii' | 'unicode'
  keys: Set<string>
  wholeKeys: Set<string>
  fragments: Set<string>
  folded?: string
  compatibility?: boolean
  normalized?: 'negative-base' | 'negative'
  contracted?: boolean
}

export function hasLatinLetters(value: unknown): boolean
export function scanLatinTokens(value: unknown, cache?: LatinTokenCache, precheck?: boolean): LatinToken[]
export function foldLatinWord(value: unknown): string
