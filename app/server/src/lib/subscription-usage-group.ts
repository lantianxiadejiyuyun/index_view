import type { SubscriptionInput, SubscriptionUsage } from './subscription-types.js'

const expiryTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
const amount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']

function formatBytes(bytes: number): string {
  const power = bytes > 0 ? Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1) : 0
  return `${amount.format(bytes / 1024 ** power)} ${units[power]}`
}

function known(value: number | null): value is number {
  return value !== null && Number.isSafeInteger(value) && value >= 0
}

function planFields({ expires_at, upload, download, total }: SubscriptionUsage) {
  const fields: { label: string; value: string }[] = []
  if (expires_at === 0) fields.push({ label: '套餐到期时间', value: '长期有效' })
  else if (known(expires_at) && Number.isFinite(new Date(expires_at).getTime())) {
    fields.push({ label: '套餐到期时间', value: `${expiryTime.format(expires_at)} (UTC+8)` })
  }
  if (total === 0) fields.push({ label: '套餐剩余流量', value: '不限流量' })
  else if (known(total) && known(upload) && known(download)) {
    fields.push({ label: '套餐剩余流量', value: formatBytes(Math.max(0, total - upload - download)) })
  }
  if (known(total)) fields.push({ label: '套餐总计流量', value: total === 0 ? '不限流量' : formatBytes(total) })
  return fields
}

export function subscriptionUsageGroup(inputs: SubscriptionInput[], occupiedNames: string[]) {
  const taken = new Set(occupiedNames)
  function uniqueName(base: string) {
    let name = base
    for (let i = 2; taken.has(name); i++) name = `${base} (${i})`
    taken.add(name)
    return name
  }
  const groupName = uniqueName('套餐流量')
  const sources = inputs.flatMap(source => {
    const fields = source.usage ? planFields(source.usage) : []
    if (!fields.length) return []
    const name = inputs.some(other => other.id !== source.id && other.name === source.name) ? `${source.name} #${source.id}` : source.name
    return [{ id: source.id, name, fields: fields.map(field => ({
      ...field, member: uniqueName(`[${name}] ${field.label} · ${field.value}`),
    })) }]
  })
  return sources.length ? { name: groupName, sources } : null
}
