import { useEffect, useRef, useState } from 'react'
import type { VideoInfo } from '../../api'
import { clock } from '../../browsePath'
import type { VideoNext } from '../../useVideoNext'

/**
 * What plays after a video (docs/SPEC-youtube-explore.md §2.4): the episodes of
 * its series with where it is in them, else the one video that is next. Beside
 * the player on desktop; under it on phones, folded to the next one.
 */
export default function UpNext({ upNext, onOpen, phone = false }: { upNext: VideoNext; onOpen: (v: VideoInfo) => void; phone?: boolean }) {
  const { next, added, series, autoplay, setAutoplay } = upNext
  const [unfolded, setUnfolded] = useState(false)
  const all = !phone || unfolded
  const list = useRef<HTMLOListElement>(null)
  const at = series?.at

  // Opens on the one playing, whatever comes before it.
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-current]')
    if (el && list.current) list.current.scrollTop = el.offsetTop
  }, [at, series?.name, all])

  if (!next && !series) return null
  const mine = added.map((v, i) => ({ v, note: i ? 'Added by you' : 'Next, added by you', next: !i, now: false }))
  const episodes = series?.videos.map((v, i) => {
    const isNext = !added.length && i === series.at + 1
    return { v, note: i === series.at ? 'Playing' : isNext ? 'Next' : '', next: isNext, now: i === series.at }
  }) ?? []
  const rows = [
    ...episodes.slice(0, (at ?? -1) + 1),
    ...mine,
    ...episodes.slice((at ?? -1) + 1),
    // The series is over, or there is none: the one after comes from elsewhere.
    ...(next && !added.length && at === (series?.videos.length ?? 0) - 1 || (!series && next && !added.length)
      ? [{ v: next!, note: 'Next', next: true, now: false }] : []),
  ]
  const shown = all ? rows : rows.filter(r => r.next)
  const foldable = phone && rows.length > shown.length || unfolded
  const name = series?.name ?? 'Up next'
  return (
    <section aria-label={series ? `Up next in ${name}` : name} className="@container flex min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 truncate text-[13px] font-semibold">{name}</h3>
        {series && <span className="shrink-0 text-xs text-base-content/60 tabular-nums">{series.at + 1} of {series.videos.length}</span>}
        <label className="relative hit ml-auto flex shrink-0 items-center gap-2 text-xs text-base-content/60 cursor-pointer">
          Autoplay
          <input type="checkbox" className="toggle toggle-primary toggle-xs" checked={autoplay} onChange={e => setAutoplay(e.target.checked)} />
        </label>
        {foldable && (
          <button type="button" onClick={() => setUnfolded(o => !o)} aria-expanded={unfolded} aria-label={unfolded ? 'Show only the next one' : `Show all of ${name}`} className="btn btn-ghost btn-sm btn-square -mr-1.5">
            <svg className={`h-4 w-4 transition-transform duration-[180ms] motion-reduce:transition-none ${unfolded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
        )}
      </div>
      {/* `relative`: the scroll above measures from this list. */}
      <ol ref={list} className={`relative -mx-1.5 flex flex-col gap-0.5 overflow-y-auto overscroll-contain ${phone ? 'max-h-80' : ''}`}>
        {shown.map(({ v, note, next, now }) => (
          <li key={`${note}${v.page_url}`} aria-current={now || undefined}>
            <button
              type="button"
              onClick={() => onOpen(v)}
              disabled={now}
              className={`group flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${next ? 'bg-base-300/60' : ''} ${now ? '' : 'hover:bg-base-300'}`}
            >
              <span className="relative w-28 @sm:w-40 shrink-0">
                {v.thumbnail
                  ? <img src={v.thumbnail} alt="" loading="lazy" className={`w-full aspect-video rounded-md object-cover bg-base-300 ${now ? 'opacity-60' : ''}`} />
                  : <span className="block w-full aspect-video rounded-md bg-base-300" />}
                {v.duration > 0 && <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 text-[10px] tabular-nums text-white">{clock(v.duration)}</span>}
              </span>
              <span className="min-w-0 flex-1 text-xs @sm:text-sm leading-snug">
                <span className={`line-clamp-2 font-medium ${now ? 'text-base-content/60' : ''}`}>{v.title}</span>
                {(note || !series) && (
                  <span className="mt-0.5 block truncate text-[11px] text-base-content/60">
                    {[note && <span key="n" className={next ? 'text-primary font-medium' : ''}>{note}</span>, !series && v.channel && ` · ${v.channel}`]}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
