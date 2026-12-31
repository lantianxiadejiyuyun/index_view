import type { ProxyNode } from './subscription-types.js'

const dayMs = 86_400_000
const offset = 8 * 3_600_000

export function trafficResetAt(exhaustedAt: number | null, day: number): number | null {
  if (exhaustedAt === null) return null
  const local = new Date(exhaustedAt + offset)
  const year = local.getUTCFullYear()
  function midnight(month: number) {
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    return Date.UTC(year, month, Math.min(day, lastDay)) - offset
  }
  const current = midnight(local.getUTCMonth())
  return current > exhaustedAt ? current : midnight(local.getUTCMonth() + 1)
}

export type ResetSettings = {
  reset_day: number
  reset_auto: number
  exhausted_at: number | null
  detected_reset_at: number | null
  reset_estimated: number
}

export function pauseUntil(settings: ResetSettings): number | null {
  const { exhausted_at, detected_reset_at } = settings
  if (exhausted_at === null) return null
  if (settings.reset_auto && detected_reset_at !== null && detected_reset_at > exhausted_at) return detected_reset_at
  return trafficResetAt(exhausted_at, settings.reset_day)
}

function parseDate(value: string): number | null {
  const parts = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(value)
  if (!parts) return null
  const year = Number(parts[1]), month = Number(parts[2]), day = Number(parts[3])
  const hour = Number(parts[4] ?? 0), minute = Number(parts[5] ?? 0), second = Number(parts[6] ?? 0)
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null
  if (hour > 23 || minute > 59 || second > 59) return null
  const zone = parts[7]?.replace(':', '') ?? '+0800'
  const hours = Number(zone.slice(1, 3)), minutes = Number(zone.slice(3))
  if (hours > 14 || minutes > 59) return null
  const zoneMinutes = (zone.startsWith('-') ? -1 : 1) * (hours * 60 + minutes)
  return Date.UTC(year, month - 1, day, hour, minute, second) - zoneMinutes * 60_000
}

export function detectReset(header: string | null, proxies: ProxyNode[], now: number) {
  const timestamps = new Set<number>()
  const monthly = new Set<number>()
  const estimates = new Set<number>()
  function addTime(value: string) {
    const time = /^\d{10}$/.test(value) ? Number(value) * 1000 : /^\d{13}$/.test(value) ? Number(value) : parseDate(value)
    if (time !== null && time > now && time <= now + 366 * dayMs) timestamps.add(time)
  }
  function addDay(value: string) {
    if (/^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 31) monthly.add(Number(value))
  }
  if (header && header.length <= 4096) {
    for (const field of header.split(';')) {
      const match = /^\s*(?:traffic[-_])?(?:next[-_])?reset(?:[-_]?(at|time|day))?\s*=\s*(.+?)\s*$/i.exec(field)
      if (!match) continue
      if (match[1]?.toLowerCase() === 'day') addDay(match[2]!)
      else addTime(match[2]!)
    }
  }
  for (const { name } of proxies) {
    if (name.length > 160 || !/重置|reset/i.test(name)) continue
    const label = name.normalize('NFKC').trim()
    const explicit = /(?:重置(?:时间|日期|日)?|resets?(?: at| on)?)\s*:?\s*(\d{4}[-/.年].+)$/i.exec(label)
    if (explicit) addTime(explicit[1]!)
    const recurring = /每月\s*(\d{1,2})\s*[日号]\s*(?:流量)?重置|重置(?:日|时间)?\s*:?\s*每月\s*(\d{1,2})\s*[日号]$/.exec(label)
    if (recurring) addDay(recurring[1] ?? recurring[2]!)
    const countdown = /(?:重置(?:流量)?(?:还剩|剩余|剩|倒计时)?|resets? in)\s*:?\s*(\d{1,3})\s*(?:天|days?)$|(\d{1,3})\s*天后(?:流量)?重置$/i.exec(label)
    if (countdown) {
      const days = Number(countdown[1] ?? countdown[2])
      if (days <= 366) estimates.add((Math.floor((now + offset) / dayMs) + Math.max(1, days)) * dayMs - offset)
    }
  }
  if (timestamps.size) return timestamps.size === 1 ? { at: [...timestamps][0]!, estimated: false } : null
  if (monthly.size) return monthly.size === 1 ? { at: trafficResetAt(now, [...monthly][0]!)!, estimated: false } : null
  return estimates.size === 1 ? { at: [...estimates][0]!, estimated: true } : null
}
