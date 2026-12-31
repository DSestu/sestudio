// What a watcher watches, in words, and how often it can check.

import type { Watcher } from './api'

const LABELS: Record<string, string> = {
  title_lang: 'Episodes and languages',
  series_episodes: 'New episodes',
  film_available: 'Film availability',
  saved_search: 'Saved search',
  tmdb_criteria: 'Genre and rating',
  channel: 'Channel',
}

/** Falls back to a plain word for a kind this build predates. */
export const kindLabel = (kind: string) => LABELS[kind] ?? 'Watcher'

export const platformOf = (w: Watcher) =>
  w.kind !== 'channel' ? '' : w.config.source === 'twitch' ? 'Twitch' : 'YouTube'

export const nameOf = (w: Watcher) => w.label || `Watcher ${w.id}`

/** "Skyyart on Twitch": the same name can be followed on both. */
export const fullNameOf = (w: Watcher) => (platformOf(w) ? `${nameOf(w)} on ${platformOf(w)}` : nameOf(w))

/** The cause of a failed check, in words. The raw error is under Details. */
export function causeOf(error: string): string {
  if (/\b(404|410)\b/.test(error)) return 'its page is gone'
  if (/time(d )?out|connect|resolve|unreachable|\b5\d\d\b/i.test(error)) return 'its site did not answer'
  return 'its site may have changed'
}

/** Check frequencies offered for watchers and their per-source defaults. */
export const INTERVALS = [
  { value: 300, label: 'Every 5 minutes' },
  { value: 1800, label: 'Every 30 minutes' },
  { value: 3600, label: 'Hourly' },
  { value: 21600, label: 'Every 6 hours' },
  { value: 86400, label: 'Daily' },
]

export function intervalLabel(seconds: number): string {
  return INTERVALS.find(i => i.value === seconds)?.label ?? `Every ${Math.round(seconds / 60)} minutes`
}

/** The Settings key whose default a watcher with interval 0 follows. */
export function intervalSetting(kind: string, config: Record<string, unknown>) {
  const source = kind === 'channel' && (config.source === 'twitch' || config.source === 'youtube') ? config.source : 'other'
  return `watcher_interval_${source}` as const
}
