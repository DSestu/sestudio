import { useEffect, useRef } from 'react'
import { useLatest, useWatchedVideo } from '../../creatorsFeed'
import { useLive } from '../../liveNow'
import { channelHref } from '../../videoLinks'
import { useWatchers, watcherForChannel } from '../../watchers'

/**
 * The followed channels' faces on top of Discover and of every channel's page:
 * live ones first, then by newest upload, with how many new videos wait.
 */
export default function ChannelStrip({ current, since }: {
  /** The channel shown, '' on Discover. */
  current: string
  since: number
}) {
  const watchers = useWatchers()
  const follows = watchers.filter(w => w.kind === 'channel')
  const live = new Set(useLive(follows.length).map(s => s.channel_url.toLowerCase()))
  const latest = useLatest() ?? []
  const isWatched = useWatchedVideo()
  const row = useRef<HTMLUListElement>(null)
  const shown = current ? watcherForChannel(watchers, current)?.id : undefined

  const channels = follows.map(w => {
    const url = String(w.config.channel_url ?? '')
    const videos = latest.filter(v => v.channel_url === url && !v.restricted)
    return {
      id: w.id,
      href: channelHref(url, String(w.config.source ?? '')),
      name: String(w.config.name || w.label),
      avatar: String(w.config.avatar ?? ''),
      live: live.has(url.toLowerCase()),
      fresh: videos.filter(v => v.timestamp > since && !isWatched(v)).length,
      newest: videos[0]?.timestamp ?? 0,
    }
  }).sort((a, b) => Number(b.live) - Number(a.live) || b.newest - a.newest)

  // The channel shown is in sight, without moving the page. Again when the
  // newest uploads or a live stream move it along the strip.
  const at = channels.findIndex(c => c.id === shown)
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-current]')
    if (el && row.current) row.current.scrollLeft = el.offsetLeft - (row.current.clientWidth - el.offsetWidth) / 2
  }, [shown, at])

  if (!follows.length) return null

  const item = 'group flex w-18 flex-col items-center gap-1.5 rounded-box pt-1 text-center focus-visible:outline-2 focus-visible:outline-primary'
  const ring = (on: boolean, live = false) => `relative rounded-full p-0.5 ring-2 transition-shadow ${on ? 'ring-primary' : live ? 'ring-error' : 'ring-transparent group-hover:ring-base-content/25'}`
  const label = (on: boolean) => `w-full truncate text-xs ${on ? 'font-semibold' : 'text-base-content/70'}`
  return (
    <nav aria-label="Your channels">
      <ul ref={row} className="relative flex gap-2 overflow-x-auto no-scrollbar -mx-(--gutter) px-(--gutter) pb-1">
        <li className="shrink-0">
          <a href="#/creators" aria-current={current ? undefined : 'page'} className={item}>
            <span className={ring(!current)}>
              <span className="flex h-13 w-13 items-center justify-center rounded-full bg-base-300 text-base-content/70">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z" />
                </svg>
              </span>
            </span>
            <span className={label(!current)}>All</span>
          </a>
        </li>
        {channels.map(c => {
          const on = c.id === shown
          return (
            <li key={c.id} className="shrink-0">
              <a href={c.href} aria-current={on ? 'page' : undefined} title={c.name} className={item}>
                <span className={ring(on, c.live)}>
                  {c.avatar
                    // No referrer: with one, YouTube's image server often refuses.
                    ? <img src={c.avatar} alt="" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden' }} className="h-13 w-13 rounded-full bg-base-300 object-cover" />
                    : <span className="flex h-13 w-13 items-center justify-center rounded-full bg-base-300 font-semibold text-base-content/70" aria-hidden="true">{c.name.slice(0, 1).toUpperCase()}</span>}
                  {c.live && <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-error px-1 text-[10px] font-bold leading-4 text-error-content">LIVE</span>}
                  {c.fresh > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold tabular-nums text-primary-content">
                      {c.fresh}<span className="sr-only"> new</span>
                    </span>
                  )}
                </span>
                <span className={label(on)}>{c.name}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
