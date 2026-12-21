import { useEffect, useRef, useState } from 'react'
import { pollWatcher, type Watcher } from '../api'
import { refreshNotifications, timeAgo } from '../notifications'
import { refreshWatchers, removeWatcher, updateWatcher, useWatchers } from '../watchers'
import CriteriaWatcherForm from './CriteriaWatcherForm'
import WatcherKindBadge from './WatcherKindBadge'
import { INTERVALS, intervalLabel, intervalSetting, kindMeta } from '../watcherKinds'
import { useSettings } from '../useSettings'

/**
 * What is being watched, above the timeline it feeds.
 *
 * Collapsed by default: the feed is what you came to read, and the watcher list
 * is a sidebar to it. The count on the summary is what makes it worth opening,
 * so it has to be readable without opening it.
 *
 * Creating a watcher happens where the thing to watch is — the bell on a title —
 * so this is only ever a list of what already exists.
 */
interface Props {
  /** Whether TMDB is configured — criteria watchers have nothing to filter on
   *  without it. */
  tmdbConfigured?: boolean
}

export default function WatchersAccordion({ tmdbConfigured = false }: Props) {
  const watchers = useWatchers()
  const [settings] = useSettings()
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function act<T>(id: number, run: () => Promise<T>): Promise<T | undefined> {
    setBusy(id)
    setError(null)
    try {
      return await run()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      return undefined
    } finally {
      setBusy(null)
    }
  }

  async function check(watcher: Watcher) {
    const result = await act(watcher.id, () => pollWatcher(watcher.id))
    if (!result) return
    // The check may have produced events and will have moved the schedule on.
    void refreshNotifications()
    void refreshWatchers()
    if (result.error) setError(`${watcher.label || 'Watcher'}: ${result.error}`)
  }

  const paused = watchers.filter(w => !w.enabled).length
  // A watcher that keeps failing, or was switched off for it: the one thing
  // here worth interrupting the feed for, so it is said on the closed summary.
  const failing = (w: Watcher) => w.consecutive_failures > 0 || (!w.enabled && !!w.last_error)
  const attention = watchers.filter(failing).length
  const ordered = [...watchers].sort((a, b) => Number(failing(b)) - Number(failing(a)))

  // Open beside the feed on a wide screen, where there is room for it; a line
  // above the feed on a phone, where the feed comes first.
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (ref.current && window.matchMedia('(min-width: 1024px)').matches) ref.current.open = true
  }, [])

  return (
    <details ref={ref} className="group rounded-box bg-base-200/60">
      <summary className="flex items-center gap-2 px-3 min-h-11 cursor-pointer list-none hover:bg-base-200 rounded-box">
        <svg
          className="w-3.5 h-3.5 shrink-0 text-base-content/40 transition-transform group-open:rotate-90"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        <span className="text-sm font-semibold">Watchers</span>
        <span className="text-sm text-base-content/65 truncate">
          {watchers.length === 0
            ? 'none yet'
            : attention > 0
              ? watchers.length
              : `${watchers.length} watching${paused ? ` · ${paused} paused` : ''}`}
        </span>
        {attention > 0 && (
          <span className="ml-auto flex items-center gap-1.5 text-sm text-warning shrink-0">
            <span className="w-2 h-2 rounded-full bg-warning" aria-hidden="true" />
            {attention} need{attention === 1 ? 's' : ''} attention
          </span>
        )}
      </summary>

      <div className="px-3 pb-3 flex flex-col gap-3">
        {watchers.length === 0 ? (
          <p className="text-sm text-base-content/60">
            Open a series and press the bell to have new episodes and languages reported
            here.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {ordered.map(watcher => (
              <li
                key={watcher.id}
                // Coloured left edge as well as the badge: it is what lets you see
                // the groups while scrolling, without reading a single label.
                className={`flex flex-col gap-2 rounded-box p-3 ring-1 border-l-4 ${
                  failing(watcher) ? 'bg-warning/8 ring-warning/40' : 'bg-base-200/40 ring-base-300'
                } ${kindMeta(watcher.kind).edge}`}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-tight truncate">
                      {watcher.label || `Watcher ${watcher.id}`}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap mt-1">
                      <WatcherKindBadge kind={watcher.kind} />
                      <span className="text-xs text-base-content/50">
                        {watcher.baselined_at === null
                          ? 'not checked yet'
                          : watcher.last_ok_at
                            ? `checked ${timeAgo(watcher.last_ok_at)}`
                            : ''}
                      </span>
                    </div>
                  </div>
                  {!watcher.enabled && (
                    <span className="badge badge-ghost badge-sm">Paused</span>
                  )}
                  {watcher.consecutive_failures > 0 && (
                    <span className="badge badge-warning badge-sm">
                      {watcher.consecutive_failures} failed
                    </span>
                  )}
                </div>

                {failing(watcher) && (
                  <div className="text-sm">
                    <p className="text-warning">
                      {watcher.enabled
                        ? 'Checks are failing; the site may have changed. Check now to retry.'
                        : 'Switched off after repeated failed checks. Turn it back on to retry.'}
                    </p>
                    {watcher.last_error && (
                      <details className="text-xs text-base-content/60 mt-0.5">
                        <summary className="cursor-pointer w-fit">Details</summary>
                        <p className="break-words mt-0.5">{watcher.last_error}</p>
                      </details>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="checkbox"
                      className="toggle toggle-primary toggle-sm"
                      checked={watcher.enabled}
                      onChange={async e => {
                        await act(watcher.id, () =>
                          updateWatcher(watcher.id, { enabled: e.target.checked }),
                        )
                      }}
                    />
                    <span>Active</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="checkbox"
                      className="toggle toggle-primary toggle-sm"
                      checked={watcher.auto_download}
                      onChange={async e => {
                        await act(watcher.id, () =>
                          updateWatcher(watcher.id, { auto_download: e.target.checked }),
                        )
                      }}
                    />
                    <span>Download automatically</span>
                  </label>

                  <select
                    aria-label="Check frequency"
                    className="select select-bordered select-sm"
                    value={watcher.interval_seconds}
                    onChange={async e => {
                      await act(watcher.id, () =>
                        updateWatcher(watcher.id, {
                          interval_seconds: Number(e.target.value),
                        }),
                      )
                    }}
                  >
                    <option value={0}>
                      {(() => {
                        const def = settings[intervalSetting(watcher.kind, watcher.config)]
                        return def ? `Default (${intervalLabel(def).toLowerCase()})` : 'Default'
                      })()}
                    </option>
                    {watcher.interval_seconds === 0 || INTERVALS.some(i => i.value === watcher.interval_seconds) ? null : (
                      <option value={watcher.interval_seconds}>
                        {intervalLabel(watcher.interval_seconds)}
                      </option>
                    )}
                    {INTERVALS.map(i => (
                      <option key={i.value} value={i.value}>
                        {i.label}
                      </option>
                    ))}
                  </select>

                  <div className="flex gap-2 ml-auto">
                    <button
                      className="btn btn-sm btn-ghost"
                      disabled={busy === watcher.id}
                      onClick={() => void check(watcher)}
                    >
                      {busy === watcher.id ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        'Check now'
                      )}
                    </button>
                    <button
                      className="btn btn-sm btn-ghost text-error"
                      disabled={busy === watcher.id}
                      onClick={() => void act(watcher.id, () => removeWatcher(watcher.id))}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="text-sm text-error">{error}</p>}

        {/* Series and films are watched from their own page, where the thing to
            watch is. Criteria have no page to start from, so they are created
            here. */}
        <CriteriaWatcherForm tmdbConfigured={tmdbConfigured} />

        <p className="text-xs text-base-content/50">
          A watcher’s first check only records what already exists, so you are not told
          about a back catalogue you already had.
        </p>
      </div>
    </details>
  )
}
