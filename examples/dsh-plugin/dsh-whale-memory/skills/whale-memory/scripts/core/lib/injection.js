// 什么时候把记忆递回去：宿主最该复用的一段判断。
//
// recall 只负责"找到"，不负责"该不该说"。这里把 docs/injection.md 的规则
// 做成可调用的函数，宿主不必自己重写一遍。
//
// 规则（按顺序，任一不过就返回空 block）：
//   1. 只在一对一里递
//   2. 一轮最多一块
//   3. 同一条 24 小时内不重复
//   4. 用户提到相关话题才递（由 recall 决定，没命中就是没提到）
//   5. 默认 strict
//   6. 递了才记（confirm 由调用方在真正塞进上下文后调用）
//   7. 没命中就闭嘴
//   8. guard 只能否决
//   9. （可选，默认关）线索表旁路：传了 cueTable 就先查线索，一个都对不上就不跑全库检索；
//      覆盖率过门槛时在 block 前面插一行迟疑提醒，并用 cueGate 做频控（同标题连贴 ≤3 次、间隔 ≥2 轮）
import { recall, renderTwoPart, markRecalled } from './self-experience.js'
import { CUE_HINT_COVER, CUE_HINT_LINE, CUE_SHORT_UNITS, cueHintFor, lookupCues } from './cue-table.js'
import { isPrivateKey } from './waking.js'
import { openView, sealedSwitch } from './visibility.js'
import { withConsistentRead } from './consistent-read.js'
import { assertSealStorage } from './seal-storage.js'

const DAY = 24 * 3600 * 1000

function alreadyInHistory(original, history) {
  const needle = original.trim()
  if (needle.length < 8 || !Array.isArray(history)) return false
  return history.some(message => {
    const content = typeof message === 'string' ? message : message?.content
    if (typeof content === 'string') return content.includes(needle)
    if (!Array.isArray(content) || !content.every(p => p?.type === 'text' && typeof p.text === 'string')) return false
    return content.map(p => p.text).join('').includes(needle)
  })
}

/**
 * 判断这一轮要不要递记忆。
 *
 * @param {string} memDir 记忆目录
 * @param {object} options
 * @param {string} options.chatKey 当前会话键
 * @param {string} options.text 当前这条用户消息
 * @param {Record<string, number>} [options.seen] 宿主保存的"递过没"记录：id → 时间戳
 * @param {number} [options.now=Date.now()]
 * @param {'strict'|'loose'} [options.mode='strict']
 * @param {(ctx:{chatKey:string,text:string})=>boolean} [options.guard] 守卫，返回 false 时一律不递
 * @param {object} [options.cueTable] 线索表（buildCueTable 的结果）。**默认不传 = 老路径**：
 *   不传就没有旁路、不插迟疑、一个字节都没变
 * @param {object} [options.cueGate] 频控（createCueGate 的结果）；不传就不限次
 * @param {number} [options.turn=0] 第几轮（频控用；宿主自己数）
 * @param {boolean} [options.cueHint=true] 传了线索表还要不要插迟疑提醒（false = 只用旁路省检索）
 * @param {false|'short'|'any'} [options.cuePrefilter=false] 要不要用线索表**跳过**全库检索：
 *   false=不跳过（默认，安全）；'short'=只对短问句（≤ CUE_SHORT_UNITS 个词）跳过；
 *   'any'=一律跳过。实测：跳过会少注一部分该递的（见 docs/reports/cue-table-zh.md 的对照数字），所以不默认开。
 * @param {number} [options.cueMinCover=CUE_HINT_COVER] 覆盖率门槛
 * @returns {{block:string, id?:string, reason:string, confirm?:()=>boolean, cue?:object}}
 *   block 为空时 reason 说明原因：vetoed / not-private / no-cue / no-hit / recently-shown
 */
export function surface(memDir, { chatKey = '', text = '', seen = {}, history, excerptChars, includeSealed, now = Date.now(), mode = 'strict', guard, cueTable = null, cueGate = null, turn = 0, cueHint = true, cuePrefilter = false, cueMinCover = CUE_HINT_COVER } = {}) {
  // 注入是给模型看的上下文，从不读全量视图：includeSealed: true 一律拒绝（S8），非布尔值同样抛 SEALED_FLAG_INVALID
  if (sealedSwitch(includeSealed)) throw new Error('includeSealed is unavailable in context')
  if (typeof guard === 'function' && guard({ chatKey, text }) === false) {
    return { block: '', reason: 'vetoed' }
  }
  if (!isPrivateKey(chatKey)) return { block: '', reason: 'not-private' }
  // 审23-阻断2：整段展示计算（开门、库 / JSONL 封存核对、线索、召回、去重判断）共用一次一致读；
  // 空文本、线索旁路这些提前返回也在门里面，坏封存日志、库分叉都照实报出去，不伪装成成功的 no-hit。
  // 有副作用的频控（cueGate.note）挪到核验通过之后，最多一次；作废的那次计算不会占掉频控次数。
  const planned = withConsistentRead(memDir, () => {
    assertSealStorage(memDir)
    openView(memDir)
    return planSurface(memDir, { text, seen, history, now, mode, cueTable, cueGate, turn, cueHint, cuePrefilter, cueMinCover })
  })
  if (!planned.hit) return planned.result
  const { hit, cue, decided } = planned
  if (decided && decided.hint && cueGate) cueGate.note(decided.key, turn)
  return present(memDir, { hit, cue, decided, text, seen, now, excerptChars })
}

// 线索 / 召回 / 去重这一段：只读、无副作用，在一致读里可以整段重算
function planSurface(memDir, { text, seen, history, now, mode, cueTable, cueGate, turn, cueHint, cuePrefilter, cueMinCover }) {
  if (!String(text || '').trim()) return { result: { block: '', reason: 'no-hit' } }

  // 线索表旁路（可选，默认不跳过）：一个线索都对不上、而且这条消息够短，才不跑全库检索。
  // 跳过判断错了的代价是"这次没递"——和 no-hit 同一个结果，不会递错东西；但会漏（数字见文档）。
  // cue 的返回形状统一成 {cover, bestId, hint, hintReason, hintKey}：没走到"要不要提醒"那一步时 hint=false。
  const cueInfo = (lookup, decided = null) => ({
    cover: lookup.cover,
    bestId: lookup.bestId,
    hint: Boolean(decided && decided.hint),
    hintReason: decided ? decided.reason : 'not-decided',
    hintKey: decided ? String(decided.key || '') : ''
  })
  let cue = null
  if (cueTable) {
    // 线索表是宿主早先建的：建表之后才封存的经历还在表里。先按当前视图把看不见的命中剔掉，
    // 再算覆盖率、最佳候选、提醒和频控键（不然 bestId / hintKey 会带出封存 id）
    cue = visibleCues(memDir, lookupCues(cueTable, text))
    const maySkip = cuePrefilter === 'any' || (cuePrefilter === 'short' && cue.units > 0 && cue.units <= CUE_SHORT_UNITS)
    if (maySkip && cue.cover <= 0) return { result: { block: '', reason: 'no-cue', cue: cueInfo(cue) } }
  }

  const hit = recall(memDir, text, { limit: 1, mode })[0]
  if (!hit) return { result: { block: '', reason: 'no-hit', ...(cue ? { cue: cueInfo(cue) } : {}) } }

  if (history && alreadyInHistory(hit.then.text, history)) {
    return { result: { block: '', reason: 'in-history', ...(cue ? { cue: cueInfo(cue) } : {}) } }
  }

  const last = Number(seen[hit.id] || 0)
  if (last && now - last < DAY) return { result: { block: '', reason: 'recently-shown', ...(cue ? { cue: cueInfo(cue) } : {}) } }

  // 迟疑提醒：覆盖率达到门槛才加这一行，且受频控约束（同标题连贴 ≤3 次、间隔 ≥2 轮）。
  // 这一行不改注入了什么，只让她把"不确定"说出来。这里只判断（gate.allow 只读），记次数在核验通过之后。
  const decided = cue ? cueHintFor({ lookup: cue, gate: cueGate, turn, minCover: cueMinCover, enabled: cueHint }) : null
  return { hit, cue: cue ? cueInfo(cue, decided) : null, decided }
}

function present(memDir, { hit, cue, decided, text, seen, now, excerptChars }) {
  let confirmed = false
  return {
    block: (decided && decided.hint ? CUE_HINT_LINE + '\n' : '') + renderTwoPart(hit, excerptChars === undefined ? undefined : { excerpt: { query: text, maxChars: excerptChars } }),
    id: hit.id,
    reason: 'ok',
    ...(cue ? { cue } : {}),
    confirm() {
      // 同一次展示只记一次：宿主重试或重复确认不会把想起次数加成 2。
      if (confirmed) return true
      // 落盘失败要如实返回 false，并且不占掉 seen，下次还能再试。
      const wrote = markRecalled(memDir, hit.id)
      if (!wrote) return false
      seen[hit.id] = now
      confirmed = true
      return true
    }
  }
}

// 线索命中按当前可见性复核（封存按现在算）：看不见的去掉，cover / bestId 按剩下的重算
function visibleCues(memDir, lookup) {
  // 先打开视图（读封存状态）再看命中：一个命中都没有、接着走线索旁路提前返回时，坏封存日志也要照实报出去
  const view = openView(memDir)
  if (!lookup.hits.length) return lookup
  // 审23b-阻断2：和 HTTP 重放同一口径，只留「现在能解析、而且看得见」的身份。
  // 以前只排除隐藏键：导入换目录、目录暂时不在时，一致读两次都是 missing 照样通过，
  // 旧线索表里后来封存的 id（这时既不在隐藏集合里、也不存在）会从 cue.bestId 带出去。
  const state = view.identityState
  const visible = (id) => {
    if (!state || view.hidesId(id)) return false
    const hit = state.resolve(id)
    return hit?.kind === 'found' && !state.byCur.get(hit.cur)?.isHidden
  }
  const hits = lookup.hits.filter((h) => visible(h.id))
  if (hits.length === lookup.hits.length) return lookup
  return { ...lookup, hits, cover: hits.length ? hits[0].cover : 0, bestId: hits.length ? hits[0].id : '' }
}

/** 本轮该不该递：只回答是/否，不碰磁盘。用于宿主自己做预算前的快速判断。 */
export function shouldInject({ chatKey = '', text = '', seen = {}, id = '', now = Date.now() } = {}) {
  if (!isPrivateKey(chatKey)) return { ok: false, reason: 'not-private' }
  if (!String(text || '').trim()) return { ok: false, reason: 'no-hit' }
  if (id && Number(seen[id] || 0) && now - Number(seen[id]) < DAY) return { ok: false, reason: 'recently-shown' }
  return { ok: true, reason: 'ok' }
}

export const INJECTION_RULES = [
  '只在一对一里递',
  '一轮最多一块',
  '同一条 24 小时内不重复',
  '用户提到相关话题才递',
  '默认用 strict',
  '递了才记',
  '没命中就闭嘴',
  '守卫只能否决'
]