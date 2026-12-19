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
import { readIdentityTable } from './record-identity.js'
import { sealState } from './identity.js'
import { withConsistentRead } from './consistent-read.js'
import { assertSealStorage } from './seal-storage.js'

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
// 身份分类、retired、旧 id 只能挡不能放，以及 H_all / E 都由 identity.sealState 计算。

/**
 * 显式读取在任何业务性的提前返回（已经醒来过、limit 0、空查询、线索旁路……）之前调它：
 * 确认封存状态和身份读得出来（坏行抛 SEAL_EVENTS_CORRUPT / EXPERIENCE_CORRUPT），不交出成功的空结果。
 */
export function assertSealReadable(dir) {
  return withConsistentRead(dir, () => {
    assertSealStorage(dir)
    return openView(dir)
  })
}

/** 「找不到这条经历」：和真的不存在时同一句话，不透露它其实是封存了 */
export function notFoundMessage(id) {
  return 'Experience not found: ' + id + '. Run `read` to check the id.（找不到这条经历：' + id + '。先用 read 看一下 id。）'
}

// ---------------------------------------------------------------- 规则
const sealRule = {
  name: 'sealed',
  open(dir, { actions = null, table = null, allowSealCorrupt = false } = {}) {
    let map = typeof actions === 'function' ? actions() : actions
    if (!(map instanceof Map)) map = lastActionsByExp(dir, { strict: !allowSealCorrupt })
    const identities = table || readIdentityTable(dir, { strictTombstones: true })
    const hidden = sealState(identities, map)
    return {
      state: hidden,
      hidesId: (id) => hidden.H_all.has(id),
      hidesRef: (id) => hidden.H_all.has(id) && !hidden.E.has(id),
      marks: (row) => Boolean(row && hidden.byCur.get(row.id)?.isHidden)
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
  if (row && row.via && typeof row.via === 'object') {
    const via = row.via
    // 全量视图算出的 via 不允许流入默认纯函数；旧版截断过的 seedCount 也无法安全重算，整段丢弃。
    if (via.view === 'full' || (Array.isArray(via.seeds) && via.seedCount !== via.seeds.length)) {
      touch()
      delete next.via
    } else if (Array.isArray(via.seeds) && via.seeds.some((id) => v.hiddenRef(id))) {
      touch()
      const seeds = via.seeds.filter((id) => !v.hiddenRef(id))
      next.via = { ...via, seeds, seedCount: seeds.length }
    }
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
    const byId = new Map(read.all.map((row) => [row.id, row]))
    const clean = (row) => {
      const successor = row?.supersededBy ? byId.get(row.supersededBy) : null
      if (!successor || visible(successor)) return row
      // 后继属于隐藏经历时，旧事实仍不复活，但也不能借 supersededBy / supersededAt 指向它。
      const next = { ...row }
      delete next.supersededBy
      delete next.supersededAt
      return next
    }
    const byKey = new Map()
    for (const [key, row] of read.byKey) if (visible(row)) byKey.set(key, clean(row))
    return { ...read, all: read.all.filter(visible).map(clean), current: read.current.filter(visible).map(clean), byKey }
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
  const opened = RULES.map((rule) => rule.open(dir, internal))
  const v = combine(opened)
  return {
    identityState: opened.find((r) => r.state)?.state || null,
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
  return withConsistentRead(dir, () => {
    // 有库时先核封存历史，再读任何默认展示内容。
    assertSealStorage(dir)
    const view = openView(dir, internal)
    return view.apply((opts && opts.kind) || 'experiences', read())
  })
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
  const other = Array.isArray(also) ? also : []
  const hiddenIds = new Set()
  // 第一遍收齐 rows 和 also 两边的全部隐藏键。不能只收 also 的行，也不能等过滤时逐行判断。
  for (const r of [...list, ...other]) {
    if (!r) continue
    if (r.sealed) {
      if (r.id) hiddenIds.add(String(r.id))
      if (r.formerId) hiddenIds.add(String(r.formerId))
    }
    for (const key of ['refsInfo', 'citedBy', 'links']) {
      for (const p of Array.isArray(r[key]) ? r[key] : []) if (p && p.sealed === true && p.id) hiddenIds.add(String(p.id))
    }
  }
  const viaNeedsDrop = (r) => r?.via && typeof r.via === 'object' && (
    r.via.view === 'full' || (Array.isArray(r.via.seeds) && r.via.seedCount !== r.via.seeds.length)
  )
  if (!hiddenIds.size && !list.some((r) => r?.sealed || viaNeedsDrop(r))) return list
  const v = combine([{ hidesId: (id) => hiddenIds.has(id), hidesRef: (id) => hiddenIds.has(id), marks: (row) => Boolean(row && row.sealed) }])
  return experiences(list, v)
}
