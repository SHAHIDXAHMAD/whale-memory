// 读出来的那一刻，哪些记录默认看不见：只有这一处判断。
//
// 0.43 起（契约升级，见 docs/contract-v1-zh.md §3.2）：封存默认就挡，不再靠各个读取口自己守。
// - 封存按「现在」算：现在封存着的经历，默认视图里看不到；按时间往回看（asOf / until）也一样，解封后恢复。
// - 引用和联想一起挡：别的记录上指向它的 then.refs / refsInfo / citedBy / links 一并去掉，不留占位。
// - 事件跟着经历走：未完事项、联想、关联事实（带 expId 的）属于看不见的经历时，默认也不出现。
// - 读不出封存状态（封存日志有坏行）就抛 SEAL_EVENTS_CORRUPT，不照常输出（空结果也一样）。
// - 明说才能看：{ includeSealed: true, reason: '…' }。includeSealed 只认布尔值 true（别的值抛 SEALED_FLAG_INVALID），
//   reason 必须是非空字符串（否则抛 SEALED_REASON_REQUIRED）。
//
// 「看不见」认的是一条经历的完整身份（隐藏身份集合）：
//   当前 id、能安全认领的旧 id（formerId，和读经历时的认领规则一样：唯一、没被显式 id 占用、不在墓碑的歧义名单里），
//   以及记录行里自带的旧式 sealed 标记。事件、事实、写前查相近、剥引用都用这同一个集合。
//
// 规则表（RULES）现在只挂「封存」一条。以后别的否决也从同一个入口接进来：
// 每条规则给出「这个 id 看不看得见」「这个引用指向的现存经历看不看得见」和「这一行带着的标记算不算看不见」。
//
// 公开读取接口只把 includeSealed / reason 交进来；同一次读里预先拿到的封存表、身份列表这类内部优化
// 走 internal 参数，公开调用的选项对象透传不进来（不然传一个空 Map 就能绕过封存）。
import { lastActionsByExp } from './seal-events.js'
import { readIdentities } from './record-identity.js'

export const SEALED_REASON_REQUIRED = 'SEALED_REASON_REQUIRED'
export const SEALED_FLAG_INVALID = 'SEALED_FLAG_INVALID'

/**
 * includeSealed 开关的唯一判断：只认 undefined / false（不开）和 true（开）。
 * 字符串 'false'、1、对象这些一律抛错——从环境变量、表单、URL 参数拿到的值最容易在这里误放行。
 * 纯函数和读取函数都用它。
 */
export function sealedSwitch(value) {
  if (value === undefined || value === false) return false
  if (value === true) return true
  const error = new TypeError('includeSealed must be true or false（includeSealed 只能是布尔值 true / false）')
  error.code = SEALED_FLAG_INVALID
  throw error
}

/**
 * 这次读要不要看全量（含封存）。includeSealed 为 true 时必须带非空的 reason，否则抛错。
 * 返回 true = 走全量（以前的行为：封存行照样返回、带 sealed 标记，引用不剥）。
 */
export function wantsFullView(opts) {
  if (!opts || !sealedSwitch(opts.includeSealed)) return false
  const reason = opts.reason
  if (typeof reason !== 'string' || !reason.trim()) {
    const error = new Error('includeSealed: true needs a non-empty reason（要看封存的内容，得写明用途：reason）')
    error.code = SEALED_REASON_REQUIRED
    throw error
  }
  return true
}

/** 公开读取接口只认这两个选项；其余（尤其是内部的 sealed 表）一律不透传 */
export function publicViewOptions(opts) {
  return { includeSealed: opts ? opts.includeSealed : undefined, reason: opts ? opts.reason : undefined }
}

// ---------------------------------------------------------------- 隐藏身份集合
// actions：每个键上最后一次封存 / 解封动作（带日志序号，见 seal-events.lastActions）。
// identities：[{ id, formerId, sealed }]，每条现存经历一项（formerId 只填能安全认领的，sealed 是行内旧式标记）。
// 一条经历封不封存：在它的当前 id 与旧 id 上找**最晚**的一次动作；一次都没有就看行内旧式标记。
// 返回 { all, existing }：all = 现存经历被挡住时的 id 与旧 id ∪ 不属于任何现存经历、最后一次是 seal 的键
// （事件、事实按它判断）；existing = 只含现存经历的那部分（剥引用按它判断：指向已经撤回、找不到了的记录的引用照旧留着）。
export function sealStateOf(actions, identity) {
  let last = null
  for (const key of [identity.id, identity.formerId]) {
    if (!key) continue
    const a = actions.get(String(key))
    if (a && (!last || a.seq > last.seq)) last = a
  }
  return last ? (last.action === 'seal' ? last : null) : (identity.sealed ? { action: 'seal', inline: true } : null)
}

export function hiddenIdentities(actions, identities) {
  const existing = new Set()
  const claimed = new Set()
  for (const r of identities || []) {
    if (!r || !r.id) continue
    const id = String(r.id)
    const former = r.formerId ? String(r.formerId) : ''
    claimed.add(id)
    if (former) claimed.add(former)
    if (sealStateOf(actions, { id, formerId: former, sealed: r.sealed })) {
      existing.add(id)
      if (former) existing.add(former)
    }
  }
  const all = new Set(existing)
  for (const [key, a] of actions) if (a.action === 'seal' && !claimed.has(String(key))) all.add(String(key))
  return { all, existing }
}

/**
 * 显式读取在任何业务性的提前返回（已经醒来过、limit 0、空查询、线索旁路……）之前调它：
 * 确认封存状态和身份读得出来（坏行抛 SEAL_EVENTS_CORRUPT / EXPERIENCE_CORRUPT），不交出成功的空结果。
 */
export function assertSealReadable(dir) {
  openView(dir)
}

/**
 * 面向模型 / 命令行的写入口用：给出的 id（含旧 id）里，哪些指向默认视图看不见的经历。
 * 写入时库内部仍按全量校验和落盘（引用要存在、旧 id 要解析成当前 id）；但回执会把旧 id 解析成当前 id 交回去，
 * 所以这些入口先拦下指向看不见经历的 id，报和「找不到」一样的话，不借回执把封存经历的当前 id 带出去。
 */
// 只拦「别名」：调用方给的是旧 id（或已经找不到的 id），而它对应的经历看不见——这时库会把它解析成当前 id 写进回执，
// 等于把封存经历的当前 id 交出去。调用方本来就给的是当前 id 的，回执里也只是它自己给的那个，不拦（写入、联想照常）。
// 经历文件有坏行时身份按读得出的行算（写路径本来就容忍坏行；坏行里的那条本来也解析不到）。
export function hiddenAmong(dir, ids) {
  const list = (Array.isArray(ids) ? ids : String(ids || '').split(/[,，\s]+/)).map((s) => String(s || '').trim()).filter(Boolean)
  if (!list.length) return []
  const identities = readIdentities(dir, { skipBad: true })
  const current = new Set(identities.map((r) => String(r.id)))
  const view = openView(dir, { identities })
  return list.filter((id) => view.hidesId(id) && !current.has(id))
}

/** 「找不到这条经历」：和真的不存在时同一句话，不透露它其实是封存了 */
export function notFoundMessage(id) {
  return 'Experience not found: ' + id + '. Run `read` to check the id.（找不到这条经历：' + id + '。先用 read 看一下 id。）'
}

// ---------------------------------------------------------------- 规则
const sealRule = {
  name: 'sealed',
  open(dir, { actions = null, identities = null, allowSealCorrupt = false } = {}) {
    // 封存按「现在」算：不带 until。调用方在同一次读里已经拿到了当前各键的最后动作（比如 SQLite 快照），就直接用
    let map = typeof actions === 'function' ? actions() : actions
    if (!(map instanceof Map)) map = lastActionsByExp(dir, { strict: !allowSealCorrupt })
    const ids = Array.isArray(identities) ? identities : readIdentities(dir)
    const hidden = hiddenIdentities(map, ids)
    return {
      hidesId: (id) => hidden.all.has(id),
      hidesRef: (id) => hidden.existing.has(id),
      marks: (row) => Boolean(row && row.sealed)
    }
  }
}

const RULES = [sealRule]

const keyOf = (id) => (id === undefined || id === null || id === '' ? '' : String(id))

function combine(active) {
  const extra = new Set()
  const hidesId = (id) => {
    const key = keyOf(id)
    return Boolean(key) && (extra.has(key) || active.some((r) => r.hidesId(key)))
  }
  // 剥引用：这次读里挡掉的行，加上身份集合里现存的被挡经历（含按时间裁掉、不在这一刻视图里的那些）
  const hiddenRef = (id) => {
    const key = keyOf(id)
    return Boolean(key) && (extra.has(key) || active.some((r) => r.hidesRef(key)))
  }
  const marked = (row) => active.some((r) => r.marks(row))
  // 旧 id 的认领交给身份集合（规则里已经按安全认领展开），这里只看当前 id
  const hidesRow = (row) => !row || marked(row) || hidesId(row.id)
  const hideRow = (row) => {
    if (!row) return
    if (row.id) extra.add(String(row.id))
    if (row.formerId) extra.add(String(row.formerId))
  }
  return { hidesId, hidesRow, hideRow, hiddenRef }
}

// ---------------------------------------------------------------- 形状
// 一条经历上指向别处的东西：then.refs（原始 id）、refsInfo（出处指路）、citedBy（反向引用）、links（联想）、via.seeds（图扩展的种子）
function stripExperience(row, v) {
  const hiddenPointer = (p) => Boolean(p) && (p.sealed === true || v.hiddenRef(p.id))
  let next = row
  const touch = () => { if (next === row) next = { ...row } }
  const refs = row && row.then && Array.isArray(row.then.refs) ? row.then.refs : null
  // refsInfo 由 then.refs 逐位派生：某一位的指路被挡，原始引用同一位也剥掉（旧数据里引用写的可能是旧 id，指路给的是当前 id）
  const info = row && Array.isArray(row.refsInfo) ? row.refsInfo : null
  const aligned = Boolean(refs && info && info.length === refs.length)
  const refHidden = (id, i) => v.hiddenRef(id) || (aligned && hiddenPointer(info[i]))
  if (refs && refs.some(refHidden)) {
    touch()
    const kept = refs.filter((id, i) => !refHidden(id, i))
    const then = { ...row.then }
    if (kept.length) then.refs = kept
    else delete then.refs
    next.then = then
  }
  for (const key of ['refsInfo', 'citedBy', 'links']) {
    const list = row && row[key]
    if (!Array.isArray(list) || !list.some(hiddenPointer)) continue
    touch()
    const kept = list.filter((p) => !hiddenPointer(p))
    if (kept.length) next[key] = kept
    else delete next[key]
  }
  if (row && row.via && Array.isArray(row.via.seeds) && row.via.seeds.some((id) => v.hiddenRef(id))) {
    touch()
    const seeds = row.via.seeds.filter((id) => !v.hiddenRef(id))
    next.via = { ...row.via, seeds, seedCount: seeds.length }
  }
  return next
}

// closeDependents：分层视图（memory-layers）的出处规则用——一条回想只有在它引用的每一件都看得见时才算数，
// 所以引用了看不见的经历的那条（以及再引用它的）也一起不出现，而不是剥掉引用后照常给。
// 不计「挡掉了几条」：默认视图不透露封存件数（第 2 轮审稿 M14）
function experiences(rows, v, { closeDependents = false } = {}) {
  const list = Array.isArray(rows) ? rows : []
  const out = new Set()
  for (const row of list) {
    if (v.hidesRow(row)) { v.hideRow(row); out.add(row) }
  }
  if (closeDependents) {
    for (let changed = true; changed;) {
      changed = false
      for (const row of list) {
        if (out.has(row)) continue
        const refs = row && row.then && Array.isArray(row.then.refs) ? row.then.refs : []
        if (refs.some((id) => v.hiddenRef(id))) { v.hideRow(row); out.add(row); changed = true }
      }
    }
  }
  const kept = list.filter((row) => !out.has(row))
  return kept.map((row) => stripExperience(row, v))
}

const eventVisible = (r, v) => !(r && r.sealed) && !v.hidesId(r && r.id)

const SHAPES = {
  // loadAll 形状的经历数组
  experiences: (rows, v) => experiences(rows, v),
  // 单条经历（逐条读）：看不见返回 null
  experience: (row, v) => (v.hidesRow(row) ? (v.hideRow(row), null) : stripExperience(row, v)),
  // 以经历 id 为 id 的事件行（未完事项、后记、想起）
  eventRows: (rows, v) => (Array.isArray(rows) ? rows : []).filter((r) => eventVisible(r, v)),
  // { rows, bad } 形状的事件读取结果
  eventLog: (read, v) => ({ ...read, rows: SHAPES.eventRows(read.rows, v) }),
  // id → 状态 的 Map（latestByExp 之类）
  eventMap: (map, v) => {
    const out = new Map()
    for (const [id, value] of map) if (!v.hidesId(id)) out.set(id, value)
    return out
  },
  // 联想事件行：两端有一端看不见就不出现
  linkRows: (rows, v) => (Array.isArray(rows) ? rows : []).filter((r) => !(r && r.sealed) && !v.hidesId(r && r.from) && !v.hidesId(r && r.to)),
  linkLog: (read, v) => ({ ...read, rows: SHAPES.linkRows(read.rows, v) }),
  // 经历 id → [{ other, … }] 的联想表
  linkMap: (map, v) => {
    const out = new Map()
    for (const [id, list] of map) {
      if (v.hidesId(id)) continue
      const kept = (list || []).filter((l) => !v.hidesId(l && l.other))
      if (kept.length) out.set(id, kept)
    }
    return out
  },
  // 事实（fact-key 的 readFacts 形状）：带 expId 且那条经历看不见的，不出现
  facts: (read, v) => {
    const visible = (r) => !(r && r.expId && v.hidesId(r.expId))
    const byKey = new Map()
    for (const [key, row] of read.byKey) if (visible(row)) byKey.set(key, row)
    return { ...read, all: read.all.filter(visible), current: read.current.filter(visible), byKey }
  },
  factList: (rows, v) => (Array.isArray(rows) ? rows : []).filter((r) => !(r && r.expId && v.hidesId(r.expId))),
  factLog: (read, v) => ({ ...read, rows: SHAPES.factList(read.rows, v) })
}

/**
 * 打开一次视图（读当前封存状态和隐藏身份集合）。**内部用**：逐条读（iterate / page）、写前查相近这类地方。
 * internal.sealed：同一次读里已经拿到的当前封存表（Map，或返回 Map 的函数）；不给就现读 seal-events.jsonl。
 * internal.identities：现存经历的身份列表；不给就现读经历文件。公开接口不许把调用方的选项透传进来。
 */
export function openView(dir, internal = {}) {
  const v = combine(RULES.map((rule) => rule.open(dir, internal)))
  return {
    hidesId: v.hidesId,
    hidesRow: v.hidesRow,
    hiddenRef: v.hiddenRef,
    // 已知看不见的经历（比如逐条读时从索引里先认出来的），id 和旧 id 都记上，剥引用时认得
    hide: (row) => v.hideRow(row),
    apply(kind, value) {
      const shape = SHAPES[kind]
      if (!shape) throw new Error('unknown visibility shape: ' + kind)
      return shape(value, v)
    },
    experiences: (rows, opts) => experiences(rows, v, opts)
  }
}

/**
 * 读出记录那一刻的过滤入口：读、过滤、剥引用一次做完。
 * - read()：读出全量（含封存、带 sealed 标记）的原样结果
 * - opts：调用方的选项，只认 includeSealed / reason / kind（形状：experiences / experience / eventRows / eventLog /
 *   eventMap / linkRows / linkLog / linkMap / facts / factList / factLog）
 * - internal：内部优化（预读的封存表、身份列表），见 openView
 */
export function readView(dir, read, opts = {}, internal = {}) {
  if (wantsFullView(publicViewOptions(opts))) return read()
  // 先确认封存状态读得出来，再交出任何结果（空结果也一样）
  const view = openView(dir, internal)
  return view.apply((opts && opts.kind) || 'experiences', read())
}

/**
 * 纯函数的保险：输入里带 sealed 标记的经历直接丢掉；带 sealed 标记的指路说明它指的那条也看不见，
 * 一并当作隐藏身份。指向它们的 then.refs、refsInfo、citedBy、links、via.seeds 都剥掉。
 * 输入应来自默认视图（那里本来就没有封存的）；这里只防有人把全量视图直接喂进来。
 */
// also：另一批行（比如召回命中）身上的封存标记也算数——它们自己带 sealed 的，id 与旧 id 都当隐藏身份；
// 它们的指路里带 sealed: true 的，指的那条也当隐藏身份。新旧快照混用时（rows 是封存前的旧快照），靠这个挡住。
export function dropMarked(rows, { also = [] } = {}) {
  const list = Array.isArray(rows) ? rows : []
  const hiddenIds = new Set()
  const collect = (r) => {
    if (!r) return
    for (const key of ['refsInfo', 'citedBy', 'links']) {
      for (const p of Array.isArray(r[key]) ? r[key] : []) if (p && p.sealed === true && p.id) hiddenIds.add(String(p.id))
    }
  }
  for (const r of list) collect(r)
  for (const r of Array.isArray(also) ? also : []) {
    collect(r)
    if (r && r.sealed) {
      if (r.id) hiddenIds.add(String(r.id))
      if (r.formerId) hiddenIds.add(String(r.formerId))
    }
  }
  if (!hiddenIds.size && !list.some((r) => r && r.sealed)) return list
  const v = combine([{ hidesId: (id) => hiddenIds.has(id), hidesRef: (id) => hiddenIds.has(id), marks: (row) => Boolean(row && row.sealed) }])
  return experiences(list, v)
}
