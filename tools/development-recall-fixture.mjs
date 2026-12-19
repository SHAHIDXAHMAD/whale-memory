import fs from 'node:fs'
import path from 'node:path'
import * as exp from '../packages/core/lib/self-experience.js'
import * as chapterEvents from '../packages/core/lib/chapter-events.js'
import * as unsaid from '../packages/core/lib/unsaid.js'

const read = name => JSON.parse(fs.readFileSync(new URL('../eval/' + name, import.meta.url), 'utf8'))
export const corpus = read('corpus.json')
export const queries = read('cases.json').recall

export function seedDevelopmentCorpus(M, fixture = corpus) {
  const FILE = path.join(M, 'self-experience.jsonl')
  const rowOf = (e) => ({
    id: e.id, at: e.at, day: new Date(e.at).toLocaleDateString('sv-SE'), author: 'self', source: 'own-time', kind: e.kind || '其它', weight: e.weight || 'normal', later: [], status: 'kept',
    then: { text: e.text, scene: '', feeling: e.feeling || [], thought: e.thought || '', unfinished: e.unfinished || '', quote: e.quote || null, ...(e.refs ? { refs: e.refs } : {}), state: { at: e.at } }
  })
  fs.writeFileSync(FILE, fixture.experiences.map((e) => JSON.stringify(rowOf(e))).join('\n') + '\n')

  // 统一身份 ② 2.1：封存了的经历，联想 / 后记 / 未完等业务写按「找不到」拒绝。
  // 语料里「先封存、后联想」的顺序现在走不通，所以封存挪到最后做：最终状态（联想在、封存在）和语料写的一样。
  const ops = [...fixture.operations.filter((o) => o.op !== 'seal'), ...fixture.operations.filter((o) => o.op === 'seal')]
  for (const o of ops) {
    let r = { ok: true }
    if (o.op === 'revise') r = exp.reviseExperience(M, { id: o.id, thought: o.thought, feeling: (o.feeling || []).join(',') })
    else if (o.op === 'unfinished') r = exp.setUnfinishedState(M, { id: o.id, choice: o.state, note: o.note || '' })
    else if (o.op === 'seal') r = exp.setSealed(M, { id: o.id, sealed: true, note: o.note || '' })
    else if (o.op === 'link') r = exp.linkExperiences(M, { from: o.from, to: o.to, reason: o.reason })
    else if (o.op === 'chapter') chapterEvents.open(M, { name: o.name, from: o.from, to: o.to })
    else if (o.op === 'unsaid') r = unsaid.leaveUnsaid(M, { chatKey: 'local:owner', kind: o.kind, text: o.text })
    if (r && r.ok === false) throw new Error('语料操作失败：' + JSON.stringify(o) + ' → ' + r.error)
  }
}
