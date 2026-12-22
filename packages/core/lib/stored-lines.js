// 存进去的话（别人说的、她写的）可能带换行。渲染成文字时，库自己写的标题和字段都顶格，
// 所以原文从第二行起一律往里缩：别人一句带换行的话，冒充不了「【现在】」「- 现在时间：」这样的行，
// 也冒充不了宿主自己拼在旁边的标题。不去认「像不像」，每一行都缩，就没有换个写法绕过去这回事。
// 原文一个字不少，空行不加东西；没有换行的，一个字节都不变。JSON 里的字段不经过这里，拿到的还是原文。
export const LINE_BREAKS = '\\n\\r\\v\\f\\x1c-\\x1e\\u0085\\u2028\\u2029'
const NEXT_LINE = new RegExp(`(\\r\\n|[${LINE_BREAKS}])(?=[^${LINE_BREAKS}])`, 'g')
const ONE_BREAK = new RegExp(`\\r\\n|[${LINE_BREAKS}]`)
const BREAK_RUN = new RegExp(`[${LINE_BREAKS}]+`, 'g')

export const indentFollowing = (text, pad) => String(text).replace(NEXT_LINE, (br) => br + pad)

// lines 里每个元素是库写的一行；元素里面再出现换行，只可能来自存进去的话
export const joinLines = (lines, pad = '  ') => lines.map((line) => indentFollowing(line, pad)).join('\n')

// 从头数起，room 个字里最多放得下几个字：每个续行多占 padLength
export function fitCount(chars, padLength, room) {
  let used = 0
  for (let i = 0; i < chars.length; i++) {
    used += 1 + (i > 0 && ONE_BREAK.test(chars[i - 1]) && !ONE_BREAK.test(chars[i]) ? padLength : 0)
    if (used > room) return i
  }
  return chars.length
}

export const splitLines = (text) => String(text).split(ONE_BREAK)

// 只该占一行的地方（标题、卡片里的一句话）：换行换成空格
export const oneLine = (text) => String(text).replace(BREAK_RUN, ' ')

// 给模型看的 JSON 文字：JSON.stringify 不转义这三个字符，照原样打出来会断行。解析出来和原来一样
export function jsonText(value, space) {
  const text = JSON.stringify(value, null, space)
  return text === undefined ? text : text.replace(/[\u0085\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}
