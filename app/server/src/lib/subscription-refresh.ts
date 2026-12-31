import { sql } from './db.js'
import { recordTraffic } from './subscription-traffic.js'
import { detectReset, pauseUntil, type ResetSettings } from './subscription-reset.js'
import type { ParsedSubscription, SubscriptionFetchRecord, SubscriptionUsage } from './subscription-types.js'

export type RefreshSource = ResetSettings & {
  id: number; user_id: number; enabled: number; revision: number; fetch_revision: number
  fetch_agent_id: number | null; refresh_interval_minutes: number; updated_at: number
  last_attempt_at: number | null; fetch_history_json: string
}

type Outcome = { parsed: ParsedSubscription; usage: SubscriptionUsage | null }
  | { error: string; transient?: boolean; usage?: SubscriptionUsage | null }

// Both paths commit the cache, next run and bounded diagnostics in one guarded
// update. Only pass public error messages, never upstream payloads or URLs.
export function finishSubscriptionRefresh(row: RefreshSource, now: number, attempts: number | null, outcome: Outcome, header: string | null = null): void {
  const finished = Math.max(now, row.updated_at + 1)
  const history = JSON.parse(row.fetch_history_json) as SubscriptionFetchRecord[]
  const transient = 'error' in outcome && outcome.transient === true
  const error = 'error' in outcome ? outcome.error : null
  history.unshift({ finished_at: finished, duration_ms: Math.max(0, finished - (row.last_attempt_at ?? finished)), attempts, error, transient })
  history.length = Math.min(history.length, 10)
  let minutes = row.refresh_interval_minutes
  if (transient) {
    let failures = 1
    while (history[failures]?.transient) failures++
    if (failures <= 4) minutes = Math.min(minutes, 5 * 2 ** (failures - 1))
  }
  const usage = outcome.usage
  const exhausted = usage && usage.total !== null && usage.total > 0 && usage.upload !== null && usage.download !== null
    && usage.upload + usage.download >= usage.total
  const exhaustedAt = exhausted ? row.last_attempt_at ?? finished : 'error' in outcome ? row.exhausted_at : null
  const detected = detectReset(header, 'parsed' in outcome ? outcome.parsed.proxies : [], finished)
  const cached = row.detected_reset_at && row.detected_reset_at > finished
    ? { at: row.detected_reset_at, estimated: Boolean(row.reset_estimated) } : null
  const hint = detected?.estimated && cached && !cached.estimated ? cached : detected ?? cached
  const detectedAt = hint?.at ?? (error && !exhausted ? row.detected_reset_at : null)
  const reset = pauseUntil({ ...row, exhausted_at: exhaustedAt, detected_reset_at: detectedAt })
  const scheduled = reset && reset > finished ? reset : finished + minutes * 60_000
  const metadata = [error, row.enabled ? scheduled : null, finished, JSON.stringify(history), exhaustedAt, detectedAt, Number(hint?.estimated ?? false)] as const
  const guard = [row.user_id, row.id, row.revision, row.fetch_revision, row.fetch_agent_id] as const
  const columns = 'last_error = ?, next_fetch_at = ?, updated_at = ?, fetch_history_json = ?, exhausted_at = ?, detected_reset_at = ?, reset_estimated = ?'
  const where = 'user_id = ? AND id = ? AND revision = ? AND fetch_revision = ? AND fetch_agent_id IS ?'
  let result
  if ('error' in outcome) {
    result = sql.run(`UPDATE subscription_sources SET usage_json = COALESCE(?, usage_json), ${columns} WHERE ${where}`,
      exhausted ? JSON.stringify(usage) : null, ...metadata, ...guard)
  } else {
    const { parsed, usage } = outcome
    result = sql.run(`UPDATE subscription_sources SET proxies_json = ?, proxy_count = ?, warnings_json = ?, usage_json = ?,
      last_success_at = ?, ${columns} WHERE ${where}`,
      JSON.stringify(parsed.proxies), parsed.proxies.length, JSON.stringify(parsed.warnings), usage ? JSON.stringify(usage) : null,
      finished, ...metadata, ...guard)
  }
  if (result.changes && usage && ('parsed' in outcome || exhausted)) recordTraffic(row.id, finished, usage)
}
