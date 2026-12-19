// 评测写库开关共用的严格日期转换。失败返回 null，由写库函数补题号和会话下标。
const FULL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const LONG_DATE = /^(\d{4})\/(\d{2})\/(\d{2}) \((Mon|Tue|Wed|Thu|Fri|Sat|Sun)\) (\d{2}):(\d{2})$/
const LOCOMO_DATE = /^(\d{1,2}):(\d{2}) (am|pm) on (\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December), (\d{4})$/
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const pad = value => String(value).padStart(2, '0')

function validDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1) return false
  const date = new Date(0)
  date.setUTCFullYear(year, month, 0)
  return day <= date.getUTCDate()
}

function validFullTime(value) {
  const match = FULL_TIME.exec(value)
  if (!match) return false
  const [, ys, mos, ds, hs, mis, ss = '0', fraction = '', zone] = match
  const year = Number(ys)
  const month = Number(mos)
  const day = Number(ds)
  const hour = Number(hs)
  const minute = Number(mis)
  const second = Number(ss)
  const millisecond = Number(fraction.padEnd(3, '0') || 0)
  const offsetHour = zone === 'Z' ? 0 : Number(zone.slice(1, 3))
  const offsetMinute = zone === 'Z' ? 0 : Number(zone.slice(4, 6))
  if (!validDate(year, month, day) || hour > 23 || minute > 59 || second > 59 ||
    offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return false
  const offset = zone === 'Z' ? 0 : (zone[0] === '+' ? 1 : -1) * (offsetHour * 60 + offsetMinute)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, millisecond)
  const ms = date.getTime() - offset * 60000
  const roundTrip = new Date(ms + offset * 60000)
  return roundTrip.getUTCFullYear() === year && roundTrip.getUTCMonth() + 1 === month &&
    roundTrip.getUTCDate() === day && roundTrip.getUTCHours() === hour && roundTrip.getUTCMinutes() === minute &&
    roundTrip.getUTCSeconds() === second && roundTrip.getUTCMilliseconds() === millisecond
}

function commonDate(value) {
  if (typeof value !== 'string') return null
  if (validFullTime(value)) return value
  const match = DATE_ONLY.exec(value)
  if (!match || !validDate(Number(match[1]), Number(match[2]), Number(match[3]))) return null
  return `${match[1]}-${match[2]}-${match[3]}T00:00:00Z`
}

export function longmemevalIsoDate(value) {
  const common = commonDate(value)
  if (common) return common
  if (typeof value !== 'string') return null
  const match = LONG_DATE.exec(value)
  if (!match) return null
  const [, year, month, day, , hour, minute] = match
  if (!validDate(Number(year), Number(month), Number(day)) || Number(hour) > 23 || Number(minute) > 59) return null
  return `${year}-${month}-${day}T${hour}:${minute}:00Z`
}

export function locomoIsoDate(value) {
  const common = commonDate(value)
  if (common) return common
  if (typeof value !== 'string') return null
  const match = LOCOMO_DATE.exec(value)
  if (!match) return null
  const [, hs, minute, meridiem, ds, monthName, year] = match
  const rawHour = Number(hs)
  const day = Number(ds)
  const month = MONTHS.indexOf(monthName) + 1
  if (rawHour < 1 || rawHour > 12 || Number(minute) > 59 || !validDate(Number(year), month, day)) return null
  const hour = (rawHour % 12) + (meridiem === 'pm' ? 12 : 0)
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${minute}:00Z`
}

export function episodeNumber(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 999) return null
  return 's' + String(value).padStart(3, '0')
}
