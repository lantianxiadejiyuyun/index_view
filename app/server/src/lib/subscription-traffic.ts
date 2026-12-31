import { sql } from './db.js'
import type { DailyTraffic, SubscriptionUsage } from './subscription-types.js'

function dayAt(time: number, daysAgo = 0) {
  return new Date(time + 8 * 3600000 - daysAgo * 86400000).toISOString().slice(0, 10)
}

export function recordTraffic(sourceId: number, time: number, usage: SubscriptionUsage) {
  const { upload, download } = usage
  if (upload === null || download === null || upload < 0 || download < 0 || !Number.isSafeInteger(upload + download)
    || !Number.isSafeInteger(upload) || !Number.isSafeInteger(download)) return
  const previous = sql.get<{ last_upload: number | null; last_download: number | null }>(
    'SELECT last_upload, last_download FROM subscription_daily_traffic WHERE source_id = ? ORDER BY day DESC LIMIT 1', sourceId)
  let sent = 0
  let received = 0
  const measured = previous?.last_upload != null && previous.last_download != null
  if (measured) {
    const reset = upload + download < previous.last_upload! + previous.last_download!
    sent = reset ? upload : Math.max(0, upload - previous.last_upload!)
    received = reset ? download : Math.max(0, download - previous.last_download!)
  }
  sql.run(`INSERT INTO subscription_daily_traffic (source_id, day, upload, download, last_upload, last_download, intervals)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(source_id, day) DO UPDATE SET
    upload = upload + excluded.upload, download = download + excluded.download,
    last_upload = excluded.last_upload, last_download = excluded.last_download, intervals = intervals + excluded.intervals`,
    sourceId, dayAt(time), sent, received, upload, download, Number(measured))
  sql.run('DELETE FROM subscription_daily_traffic WHERE source_id = ? AND day < ?', sourceId, dayAt(time, 29))
}

export function dailyTraffic(userId: number, sourceId?: number) {
  const rows = sql.all<DailyTraffic & { source_id: number }>(`SELECT source_id, day, upload, download, intervals
    FROM subscription_daily_traffic JOIN subscription_sources ON id = source_id
    WHERE user_id = ? AND day >= ? AND (? IS NULL OR source_id = ?) ORDER BY day`,
    userId, dayAt(Date.now(), 29), sourceId ?? null, sourceId ?? null)
  const result = new Map<number, DailyTraffic[]>()
  for (const { source_id, ...entry } of rows) {
    const entries = result.get(source_id) ?? []
    entries.push(entry)
    result.set(source_id, entries)
  }
  return result
}
