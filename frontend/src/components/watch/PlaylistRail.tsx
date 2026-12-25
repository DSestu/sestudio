import { useRef, type CSSProperties } from 'react'
import type { EpisodeDetail } from '../../api'
import type { SeasonList } from '../../useSeasonLists'
import type { ShowSeason } from '../../useShowSeasons'
import EpisodeMist from './EpisodeMist'
import { aiSaved } from './mist'

interface Props {
  /** The page's own season, whose episodes are `episodes`. */
  season: number
  episodes: EpisodeDetail[]
  /** Every season of the show; empty when there is only one. */
  seasons: ShowSeason[]
  seasonLists: Record<number, SeasonList>
  currentNumber: number | null
  nextLabel: string | null
  watchOf: (season: number, episode: number) => { watched: boolean; progress?: number }
  /** The rate of the AI frames saved in an episode's file on disk, 0 for none. */
  aiOf?: (season: number, episode: number) => number
  onPlay: (ep: EpisodeDetail) => void
  onPlayOther: (season: ShowSeason, ep: EpisodeDetail) => void
  onNext: () => void
  shuffle?: boolean
  /** The pick Next plays, outlined in the grid while shuffle is on. */
  nextNumber?: number
  onShuffle?: (on: boolean) => void
  /** The next episode plays by itself when one ends. */
  autoplay?: boolean
  onAutoplay?: (on: boolean) => void
  /** Open the list (the Episodes item, or a tap on touch). */
  onOpen: () => void
  /** Hidden while the sheet is open over it, or pinned. */
  hidden: boolean
  /** The pinned column is where the sheet slides to, so the rail leaves that way. */
  leaving: boolean
}

const pad = (n: number) => String(n).padStart(2, '0')

export const ShuffleIcon = () => (
  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
  </svg>
)

/**
 * The collapsed playlist (docs/SPEC-watch-page.md, C): a glass rail, the twin of
 * the nav rail. What is playing, what is next, and a square per episode.
 */
export default function PlaylistRail({
  season, episodes, seasons, seasonLists, currentNumber, nextLabel, watchOf, aiOf = () => 0, onPlay, onPlayOther,
  onNext, shuffle, nextNumber, onShuffle, autoplay, onAutoplay, onOpen, hidden, leaving,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const groups = (seasons.length > 1 ? seasons : [{ season_number: season, page_url: '', source: '', current: true }]).map(s => ({
    s,
    list: s.season_number === season ? episodes : (seasonLists[s.season_number]?.status === 'ok'
      ? (seasonLists[s.season_number] as Extract<SeasonList, { status: 'ok' }>).episodes
      : null),
  }))
  const square = (s: ShowSeason, ep: EpisodeDetail) => {
    const here = s.season_number === season
    const playing = here && ep.number === currentNumber
    const w = watchOf(s.season_number, ep.number)
    const ai = aiOf(s.season_number, ep.number)
    const saved = ai ? ` · ${aiSaved(ai)}` : ''
    const started = !w.watched && w.progress !== undefined && w.progress > 0 && w.progress < 1
    const style: CSSProperties | undefined = started
      ? { background: `linear-gradient(90deg, color-mix(in oklch, var(--color-primary) 70%, transparent) ${Math.round(w.progress! * 100)}%, rgb(255 255 255 / .07) ${Math.round(w.progress! * 100)}%)` }
      : undefined
    return (
      <button
        key={ep.number}
        type="button"
        title={`S${pad(s.season_number)}E${pad(ep.number)} · ${ep.title}${saved}`}
        aria-label={`Play ${ep.title}${saved}`}
        data-mist={ai ? '' : undefined}
        aria-current={playing ? 'true' : undefined}
        onClick={() => (here ? onPlay(ep) : onPlayOther(s, ep))}
        style={style}
        className={`w-3.25 h-3.25 rounded-[4px] transition-transform hover:scale-125 ${
          playing ? 'bg-primary ring-2 ring-primary/35' : shuffle && here && ep.number === nextNumber ? 'ring-2 ring-primary/70 ' + (w.watched ? 'bg-success/65' : 'bg-white/7') : w.watched ? 'bg-success/65' : started ? '' : 'bg-white/7'
        }`}
      />
    )
  }
  return (
    <div
      inert={hidden}
      className={`absolute inset-y-0 right-0 w-21 glass rounded-2xl flex flex-col items-center gap-2 px-1.75 py-2.5 transition-[opacity,translate] duration-[180ms] ease-smooth motion-reduce:transition-opacity ${
        hidden ? `opacity-0 pointer-events-none ${leaving ? '-translate-x-4' : ''}` : ''
      }`}
    >
      <button
        type="button"
        data-rail-open
        onClick={onOpen}
        className="flex flex-col items-center gap-1 w-18 py-1 text-[11px] font-medium text-base-content/65 hover:text-base-content transition-colors"
      >
        <span className="grid place-items-center w-13 h-8 rounded-[10px]">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
            <path d="M9 6h11M9 12h11M9 18h11" />
            <circle cx="4.5" cy="6" r="1" fill="currentColor" />
            <circle cx="4.5" cy="12" r="1" fill="currentColor" />
            <circle cx="4.5" cy="18" r="1" fill="currentColor" />
          </svg>
        </span>
        Episodes
      </button>
      {currentNumber !== null && (
        <div className="w-full text-center rounded-[10px] bg-primary/22 py-1.5">
          <span className="block text-[10px] opacity-70">Playing</span>
          <b className="block text-[13px] text-primary">{`S${season} · E${pad(currentNumber)}`}</b>
        </div>
      )}
      {nextLabel && (
        <button
          type="button"
          onClick={onNext}
          className="w-full flex flex-col items-center gap-0.5 rounded-[10px] bg-white/6 py-1.5 text-xs font-semibold transition-transform active:scale-92"
        >
          <span className="inline-flex items-center gap-1">
            {shuffle && <ShuffleIcon />}
            ▶ Next
          </span>
          <span className="text-[10px] font-normal opacity-60">{nextLabel}</span>
        </button>
      )}
      {onShuffle && (
        <button
          type="button"
          aria-pressed={!!shuffle}
          aria-label="Shuffle"
          title="Shuffle: unwatched episodes first"
          onClick={() => onShuffle(!shuffle)}
          className={`w-full flex items-center justify-center gap-1 rounded-[10px] py-1 text-[11px] font-medium transition-colors ${
            shuffle ? 'bg-primary/22 text-primary' : 'bg-white/6 text-base-content/65 hover:text-base-content'
          }`}
        >
          <ShuffleIcon />
          Shuffle
        </button>
      )}
      {onAutoplay && (
        <button
          type="button"
          aria-pressed={!!autoplay}
          title="Autoplay: the next episode starts when this one ends"
          onClick={() => onAutoplay(!autoplay)}
          className={`w-full rounded-[10px] py-1 text-[11px] font-medium transition-colors ${
            autoplay ? 'bg-primary/22 text-primary' : 'bg-white/6 text-base-content/65 hover:text-base-content'
          }`}
        >
          Autoplay
        </button>
      )}
      <div ref={scroller} className="relative isolate flex-1 min-h-0 w-full overflow-y-auto [scrollbar-width:none] flex flex-col gap-2 pt-1">
        <EpisodeMist list={scroller} squares />
        {groups.map(({ s, list }) => (
          <div key={s.season_number}>
            <p className="mb-1 text-center text-[10px] font-bold text-base-content/55">S{s.season_number}</p>
            {list ? (
              <div className="grid grid-cols-4 gap-1 justify-center justify-items-center">{list.map(ep => square(s, ep))}</div>
            ) : (
              <p className="text-center text-[10px] text-base-content/40">—</p>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
