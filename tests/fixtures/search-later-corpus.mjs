// tests/search-later.test.mjs 和 tests/search-budget.test.mjs 用的附块夹具。数据全是虚构的，只依赖种子。

export const LATER_TITLE = '（下面几条比这组晚，只因和这组有相同的字词、或者引用了这组的记录才列在这里，不一定是同一件事）'

// 去掉全部附块：text 里的标题加附块段，items 里的 after。
// 附块在这组的记录（以及「这组还有 N 条没放下」）之后、下一个空行之前；按标题位置和每条附块最后一个字段的原文定边界。
export function stripLater(result) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.items)) return result
  let text = result.text
  let cursor = 0
  const items = result.items.map((item) => {
    if (!item.after) return item
    const title = text.indexOf(LATER_TITLE, cursor)
    if (title < 1) throw new Error('附块标题没找到')
    let end = title
    for (const entry of item.after) for (const field of entry.fields) {
      const at = text.indexOf(field.text, end)
      if (at < 0) throw new Error('附块字段没找到')
      end = at + field.text.length
    }
    text = text.slice(0, title - 1) + text.slice(end)
    cursor = title - 1
    const { after, ...rest } = item
    return rest
  })
  return { ...result, text, items }
}

export const wording = ['最新', '更新', '改成', '替代', '现在', '当前', '过期', '有效']

const VOCAB = ['钢琴课', '星巴克', '停车位', '咖啡店', '游泳馆', '图书证', '羽毛球', '新校区', '奶茶店', '实验室',
  '自行车', '打印店', '展览馆', '体育课', '研讨会', '社团展', '宿舍楼', '快递站', '洗衣房', '面包房']
const LATIN = ['iPhone', 'Switch', 'Kindle', 'running', 'Python']
const PAD = '的了在是我你他'

// 确定性随机语料：单条成组和会话组混合，有的没有时间，有的带 refs（含指向不存在的 id），有的很长。
export function laterCases({ rounds = 12, seed = 20261220 } = {}) {
  let state = seed
  const rnd = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648
  const pick = (list) => list[Math.floor(rnd() * list.length)]
  const iso = (minutes) => new Date(Date.UTC(2026, 2, 1) + minutes * 60000).toISOString()
  const text = () => {
    const parts = []
    const n = 1 + Math.floor(rnd() * 3)
    for (let i = 0; i < n; i++) parts.push(pick(VOCAB))
    if (rnd() < 0.25) parts.push(pick(LATIN))
    if (rnd() < 0.2) parts.push(String(100 + Math.floor(rnd() * 30)))
    parts.push(pick(['今天', '晚上', '一起', '又去了', '路过', '约好了']))
    let body = parts.sort(() => rnd() - 0.5).join(rnd() < 0.5 ? '，' : ' ')
    const roll = rnd()
    if (roll > 0.85) body += PAD.repeat(150 + Math.floor(rnd() * 600))
    else if (roll > 0.7) body += PAD.repeat(20 + Math.floor(rnd() * 80))
    return body
  }
  const cases = []
  for (let round = 0; round < rounds; round++) {
    const rows = []
    const ids = []
    const groups = 3 + Math.floor(rnd() * 25)
    for (let g = 0; g < groups; g++) {
      const session = rnd() < 0.4
      const turns = session ? 1 + Math.floor(rnd() * 8) : 1
      const base = Math.floor(rnd() * 20000)
      for (let t = 0; t < turns; t++) {
        const state = {}
        if (session) {
          state.episode = 'ep' + round + '_' + g
          if (rnd() < 0.85) {
            state.speaker = t % 2 ? 'assistant' : 'user'
            state.turn = 't' + String(t).padStart(3, '0')
          }
        }
        const row = { id: `r${round}_${g}_${t}`, source: 'test', then: { text: text(), state } }
        if (rnd() < 0.92) row.at = iso(base + t * 3)
        if (rnd() < 0.2 && ids.length) {
          const refs = []
          const count = 1 + Math.floor(rnd() * 3)
          for (let i = 0; i < count; i++) refs.push(rnd() < 0.15 ? 'ghost' + i : pick(ids))
          row.then.refs = refs
        }
        rows.push(row)
        ids.push(row.id)
      }
    }
    for (let q = 0; q < 8; q++) {
      const query = rnd() < 0.7 ? pick(VOCAB) : pick(VOCAB) + ' ' + pick(VOCAB)
      cases.push({
        rows, query,
        options: {
          lang: 'zh',
          limit: pick([1, 2, 3, 5, 10, 20]),
          maxChars: pick([2000, 2500, 3500, 6000, 16000, 64000, null]),
          packing: pick(['v2', 'top1whole']),
          noteVariant: pick(['A', 'B'])
        }
      })
    }
  }
  return cases
}
