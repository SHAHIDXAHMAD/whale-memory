/** 返回 Porter2 词干，不附加不规则动词等价键。 */
export function porter2(input: string): string

/** 原词、Porter2 词干及不规则动词词基的并集；cache 可跨调用复用。 */
export function equivalentKeys(word: string, cache?: Map<string, Set<string>>): Set<string>

export const IRREGULAR_VERB_COUNT: number
