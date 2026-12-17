// LongMemEval 会话级语料构造。只保留当前一题，不接触其它题的数据。

export function isAbstention(questionId) {
  // 官方 print_retrieval_metrics.py 用 '_abs' not in question_id。
  return String(questionId || '').includes('_abs')
}

export function buildCorpus(question) {
  const ids = question.haystack_session_ids
  const sessions = question.haystack_sessions
  const dates = question.haystack_dates
  if (!Array.isArray(ids) || !Array.isArray(sessions) || !Array.isArray(dates) ||
      ids.length !== sessions.length || dates.length !== ids.length) {
    throw new Error(`题目 ${question.question_id} 的 haystack 字段缺失或长度不一致`)
  }
  const docs = sessions.map((turns, i) => {
    if (!Array.isArray(turns)) throw new Error(`题目 ${question.question_id} 的会话 ${ids[i]} 不是数组`)
    const userTurns = turns.filter(turn => turn.role === 'user')
    // 官方 process_item_flat_index(granularity='session')：所有 user 轮用一个空格连接。
    const text = userTurns.map(turn => String(turn.content ?? '')).join(' ')
    let id = String(ids[i])
    // 官方 Python str.replace 默认替换全部；answer 会话若没有任何 user 轮
    // has_answer=true，把所有 answer 改成 noans，不再是正确文档。
    if (id.includes('answer') && !userTurns.some(turn => turn.has_answer === true)) id = id.replaceAll('answer', 'noans')
    return { id, sourceId: String(ids[i]), text, date: String(dates[i] ?? ''), userTurns }
  })
  const correctDocs = [...new Set(docs.filter(doc => doc.id.includes('answer')).map(doc => doc.id))]
  return { docs, correctDocs }
}

// addExperience 的公开正文上限是 2000 个 UTF-16 code unit。优先在 user 轮边界
// 分段；单轮过长时优先在空白处分段，不删正文。空会话没有可写入的经历。
export function experienceTexts(doc, limit = 2000) {
  const chunks = []
  let current = ''
  const push = () => {
    if (current.trim()) chunks.push(current)
    current = ''
  }
  for (const turn of doc.userTurns) {
    let text = String(turn.content ?? '')
    if (!text) continue
    if (current && current.length + 1 + text.length <= limit) {
      current += ' ' + text
      continue
    }
    push()
    while (text.length > limit) {
      let cut = limit
      // 不切开代理对；上限按 code unit 计算，与 core 一致。
      if (cut > 0 && /[\uD800-\uDBFF]/.test(text[cut - 1]) && /[\uDC00-\uDFFF]/.test(text[cut])) cut--
      const whitespace = text.slice(Math.floor(cut / 2), cut).search(/\s(?=\S*$)/u)
      if (whitespace >= 0) cut = Math.floor(cut / 2) + whitespace + 1
      const chunk = text.slice(0, cut)
      // 与普通 push() 一样，纯空白段不能交给公开写入口；其它正文逐字保留。
      if (chunk.trim()) chunks.push(chunk)
      text = text.slice(cut)
    }
    current = text
  }
  push()
  // 正常情况下上面的逐轮拼接已经与 doc.text 相同；没有 userTurns 时保留文本口径。
  if (!chunks.length && doc.text.trim()) {
    for (let offset = 0; offset < doc.text.length; offset += limit) chunks.push(doc.text.slice(offset, offset + limit))
  }
  return chunks
}
