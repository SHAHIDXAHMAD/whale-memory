// tests/search-budget.test.mjs 用的确定性随机语料：中英混合、长短不一、有的没有 episode / 说话人 / 时间，
// 参数覆盖各档 maxChars、limit、两种装法、两种语言、两种说明。只依赖种子，不依赖被测代码。
export function budgetCases({ rounds = 24, hard = false } = {}) {
  let seed = hard ? 777 : 4242
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const pick = (list) => list[Math.floor(rnd() * list.length)]
  const zh = ['灯塔', '书店', '钥匙', '风筝', '海风', '小猫', '下雨', '晚饭', '火车', '图书馆', '面包', '咖啡']
  const en = ['cat', 'dog', 'lighthouse', 'Book', 'rain', "needn't", 'coffee', 'train', 'bread', 'key', 'kite', 'café']
  const filler = (n) => {
    let s = ''
    while ([...s].length < n) s += rnd() < 0.5 ? '的了在是我你他'[Math.floor(rnd() * 7)] : ' lorem ipsum '
    return s
  }
  const text = () => {
    const parts = []
    const n = 1 + Math.floor(rnd() * 6)
    for (let i = 0; i < n; i++) parts.push(rnd() < 0.5 ? pick(zh) : pick(en))
    const long = rnd()
    parts.push(filler(long < (hard ? 0.3 : 0.7) ? Math.floor(rnd() * 80)
      : long < (hard ? 0.6 : 0.95) ? 200 + Math.floor(rnd() * 1500) : 2000 + Math.floor(rnd() * 5000)))
    return parts.sort(() => rnd() - 0.5).join(rnd() < 0.5 ? ' ' : '')
  }
  const iso = (hours) => new Date(Date.UTC(2026, 0, 1) + hours * 3600e3).toISOString()
  const corpus = () => {
    const rows = []
    const episodes = 1 + Math.floor(rnd() * 25)
    for (let e = 0; e < episodes; e++) {
      const turns = 1 + Math.floor(rnd() * 30)
      const episode = rnd() < 0.9 ? 'ep' + e : undefined
      for (let t = 0; t < turns; t++) {
        const state = {}
        if (episode) state.episode = episode
        if (rnd() < 0.85) {
          state.speaker = t % 2 ? 'assistant' : 'user'
          state.turn = 't' + String(t).padStart(3, '0')
        }
        const then = { text: text(), state }
        if (rnd() < 0.15) then.thought = text()
        if (rnd() < 0.05) then.feeling = pick(['开心', 'calm', '有点累'])
        if (rnd() < 0.05) then.quote = { text: text(), source: pick(['书', 'a film']) }
        const row = { id: `r${e}_${t}_${Math.floor(rnd() * 1e6)}`, source: pick(['test', 'chat']), then }
        if (rnd() < 0.9) row.at = iso(e * 50 + t)
        rows.push(row)
      }
    }
    return rows
  }
  const cases = []
  for (let round = 0; round < rounds; round++) {
    const rows = corpus()
    for (let q = 0; q < 6; q++) {
      const query = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => rnd() < 0.5 ? pick(zh) : pick(en)).join(' ')
      const options = {
        maxChars: hard ? pick([2000, 2050, 2200, 2500, 3000, 4000]) : pick([2000, 2100, 2500, 4000, 8000, 16000, 32000, 64000, null]),
        limit: pick([1, 2, 3, 10, 20]),
        packing: pick(['v2', 'top1whole']),
        lang: pick(['zh', 'en']),
        noteVariant: pick(['A', 'B'])
      }
      cases.push({ rows, query, options })
    }
  }
  return cases
}

// 极端库：20 组 × 400 条，每条都命中查询词
export function extremeRows() {
  const rows = []
  for (let e = 0; e < 20; e++) for (let t = 0; t < 400; t++) rows.push({
    id: `r${e}_${t}`,
    source: 'bench',
    at: new Date(Date.UTC(2026, 0, 1) + (e * 400 + t) * 60e3).toISOString(),
    then: {
      text: `灯塔 lighthouse ${e} ${t} ` + '海风吹过书店的窗户，'.repeat(4),
      state: { episode: 'ep' + e, speaker: t % 2 ? 'assistant' : 'user', turn: 't' + String(t).padStart(3, '0') }
    }
  })
  return rows
}
