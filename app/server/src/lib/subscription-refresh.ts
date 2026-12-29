import { sql } from './db.js'
import type { ParsedSubscription, SubscriptionFetchRecord, SubscriptionUsage } from './subscription-types.js'

export type RefreshSource = {
  id: number; user_id: number; enabled: number; revision: number; fetch_revision: number
  fetch_agent_id: number | null; refresh_interval_minutes: number; updated_at: number
  last_attempt_at: number | null; fetch_history_json: string
}

type Outcome = { parsed: ParsedSubscription; usage: SubscriptionUsage | null }
  | { error: string; transient?: boolean }

// Both paths commit the cache, next run and bounded diagnostics in one guarded
// update. Only pass public error messages, never upstream payloads or URLs.
export function finishSubscriptionRefresh(row: RefreshSource, now: number, attempts: number | null, outcome: Outcome): void {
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
  const next = row.enabled ? finished + minutes * 60_000 : null
  const metadata = [error, next, finished, JSON.stringify(history)] as const
  const guard = [row.user_id, row.id, row.revision, row.fetch_revision, row.fetch_agent_id] as const
  const columns = 'last_error = ?, next_fetch_at = ?, updated_at = ?, fetch_history_json = ?'
  const where = 'user_id = ? AND id = ? AND revision = ? AND fetch_revision = ? AND fetch_agent_id IS ?'
  if ('error' in outcome) {
    // Leave the last known-good node list, usage and success time untouched.
    sql.run(`UPDATE subscription_sources SET ${columns} WHERE ${where}`, ...metadata, ...guard)
  } else {
    const { parsed, usage } = outcome
    sql.run(`UPDATE subscription_sources SET proxies_json = ?, proxy_count = ?, warnings_json = ?, usage_json = ?,
      last_success_at = ?, ${columns} WHERE ${where}`,
      JSON.stringify(parsed.proxies), parsed.proxies.length, JSON.stringify(parsed.warnings), usage ? JSON.stringify(usage) : null,
      finished, ...metadata, ...guard)
  }
}
