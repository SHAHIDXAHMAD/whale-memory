import { randomBytes } from 'node:crypto'
import { openDesk } from './window.mjs'

const id = 'liubai-desk'
const slotKey = 'oneWindow'
const local = c => c?.kind === 'local' && c.chatKey === 'local:owner' && c.chatId === 'owner'
const reply = content => ({ content })
const declined = () => reply('未进入。可以稍后重新查看，也可以离开。')
const format = ms => new Date(ms + 28800000).toISOString().slice(0, 16).replace('T', ' ')
const valid = r => Number.isSafeInteger(r?.from) && Number.isSafeInteger(r.until) &&
  r.until > r.from && r.until - r.from <= 3600000
const terms = '这里只能在海边的空白书桌停留。书架和写作关闭，书桌不另调模型。普通会话可能记下操作与时间，屏幕不展示窗口。可以合上或撤回，回合结束、停用或到时会自动合上。不需要交作品或汇报。'
let enabled = false
let generation = 0
let visit = null
let offers = new WeakMap()

function invalidate() {
  generation++
  offers = new WeakMap()
}
function closeVisit() {
  invalidate()
  const current = visit
  visit = null
  if (current) {
    clearInterval(current.timer)
    current.window?.close()
  }
}
export const hooks = { onMessage: invalidate }
export function available(c = {}) {
  return local(c) || (!c.kind && (!c.chatKey || Object.hasOwn(c, 'event')))
}
export function activate() { enabled = true }
export function deactivate() { enabled = false; closeVisit() }
export function dispose() { deactivate() }

function schedule(args) {
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(args.start) ||
      !Number.isInteger(args.minutes) || args.minutes < 1 || args.minutes > 60) return
  const from = Date.parse(args.start.replace(' ', 'T') + ':00+08:00')
  if (Number.isFinite(from) && from > Date.now() && format(from) === args.start) {
    return { from, until: from + args.minutes * 60000 }
  }
}

export function setup(api) {
  closeVisit()
  const { storage } = api
  const localTurn = c => enabled && local(c) && api.isSkillActive(id, c) &&
    c.session?.status === 'running'
  const allowed = c => localTurn(c) && c.proactive === true && storage.readable()
  const quiet = c => Array.isArray(c.triggerEntries) && c.triggerEntries.length === 0 &&
    c.onebot?.connected === true && c.store.unreadCount(c.chatKey) === 0
  const within = r => r === null || (valid(r) && r.from <= Date.now() && Date.now() < r.until)
  function alive(current) {
    try {
      return visit === current && current.ctx.session === current.session &&
        allowed(current.ctx) && Date.now() < current.until &&
        performance.now() < current.limit && JSON.stringify(storage.get(slotKey)) === current.slot
    } catch { return false }
  }
  async function enter(c, code, slot) {
    const offer = offers.get(c.session)
    offers.delete(c.session)
    if (!offer || visit || offer.code !== code || offer.generation !== generation ||
        offer.expires <= performance.now() || !quiet(c) || !within(slot) ||
        offer.slot !== JSON.stringify(slot)) return declined()
    invalidate()
    const until = Math.min(Date.now() + 80000, slot?.until ?? Infinity)
    const current = { ctx: c, session: c.session, slot: offer.slot, until,
      limit: performance.now() + until - Date.now() }
    visit = current
    try {
      current.window = openDesk(() => { if (visit === current) closeVisit() })
      current.timer = setInterval(() => {
        if (visit === current && !alive(current)) closeVisit()
      }, 200)
      if (await current.window.ready && alive(current)) {
        return reply('已进入海边的书桌。可以在这里停一会儿，或选择合上。')
      }
    } catch {}
    if (visit === current) closeVisit()
    return declined()
  }
  function execute(c, args) {
    try {
      if (!localTurn(c) || !args || Object.getPrototypeOf(args) !== Object.prototype) return declined()
      const { action } = args
      const fields = action === '选时' ? 'action,minutes,start' :
        action === '同意并现在进入' ? 'action,code' : 'action'
      if (Object.keys(args).sort().join(',') !== fields) return declined()
      if (action === '合上' || action === '撤回') {
        closeVisit()
        if (action === '合上') return reply('已合上。')
        if (!storage.readable()) return reply('已合上，撤回时段未确认。')
        storage.remove(slotKey)
        return reply(storage.readable() && storage.get(slotKey) === null ? '已撤回。' : '已合上，撤回时段未确认。')
      }
      if (!allowed(c)) return declined()
      const slot = storage.get(slotKey)
      if (action === '同意并现在进入') return enter(c, args.code, slot)
      if (visit && !alive(visit)) closeVisit()
      if (visit) return reply('书桌已打开。可合上或撤回。')
      if (!quiet(c)) return declined()
      if (action === '选时') {
        const next = schedule(args)
        if (!next) return reply('可选未来的北京时间，时长一至六十分钟。')
        invalidate()
        storage.set(slotKey, next)
        return reply(storage.readable() && JSON.stringify(storage.get(slotKey)) === JSON.stringify(next)
          ? '已登记。不会自动唤醒。' : '登记未确认。')
      }
      if (action !== '查看') return declined()
      if (!within(slot)) {
        return reply(valid(slot) ? '原时段为北京时间 ' + format(slot.from) + ' 至 ' +
          format(slot.until) + '，可改约或撤回。' : '时段无法确认，可撤回。')
      }
      const code = randomBytes(12).toString('hex')
      offers.set(c.session, { code, slot: JSON.stringify(slot), generation, expires: performance.now() + 60000 })
      return reply(terms + ' 本次最多八十秒，预约到点即合上。若愿意，下一次单独调用“同意并现在进入”，确认码 ' + code)
    } catch {
      closeVisit()
      return reply('操作未确认，请稍后查看。')
    }
  }
  api.registerTool({
    id: 'window', name: '留白书桌',
    description: '本机主动回合可查看、选时、进入空白书桌、合上或撤回。选时不会唤醒。请勿填写正文。',
    parameters: { type: 'object', required: ['action'], additionalProperties: false, properties: {
      action: { type: 'string', enum: ['查看', '选时', '同意并现在进入', '合上', '撤回'] },
      code: { type: 'string', description: '仅进入时填写本回合刚查看到的确认码。' },
      start: { type: 'string', description: '仅选时填北京时间 YYYY-MM-DD HH:mm' },
      minutes: { type: 'integer', minimum: 1, maximum: 60 }
    } },
    execute
  })
  activate()
}
