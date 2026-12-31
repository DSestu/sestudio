import { useEffect, type ReactNode } from 'react'
import type { TmdbMeta } from '../../api'
import { panelAfter, type Saved } from '../../libraryShows'
import { relativeTime } from '../../rowItems'
import { afterModal, useModalBack } from '../../useModalBack'
import { useMedia } from '../../useMedia'
import { Poster } from '../MediaCard'
import BottomSheet from '../watch/BottomSheet'
import { posterOf, wide } from './pictures'
import ShowCard, { type Picking } from './ShowCard'
import { sheetIcon } from './sheetIcons'

interface Props extends Picking {
  /** In the user's order. */
  shows: Saved[]
  metas: ReadonlyMap<string, TmdbMeta>
  /** The key of the one opened. */
  open: string | null
  onShow: (key: string | null) => void
  onArrange: () => void
  onWatch: (show: Saved) => void
  onRemove: (show: Saved) => void
  /** Looks up a title like it. */
  onSearch: (title: string) => void
  onActions: (show: Saved, at: HTMLElement) => void
}

/** A wall of the posters the user loves, in their order (docs/SPEC-library.md §5). */
export default function FavouritesTab({ shows, metas, open, onShow, onArrange, onWatch, onRemove, onSearch, selecting, picked, onPick, onActions }: Props) {
  const sm = useMedia('(min-width: 640px)'), md = useMedia('(min-width: 768px)'), lg = useMedia('(min-width: 1024px)'), xl = useMedia('(min-width: 1280px)')
  const columns = xl ? 9 : lg ? 7 : md ? 5 : sm ? 4 : 3
  const at = selecting ? -1 : shows.findIndex(s => s.key === open)
  const shown = shows[at] as Saved | undefined
  const closing = () => onShow(null)
  useModalBack(!!shown && !md, closing)
  useEffect(() => {
    if (!shown || !md) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onShow(null) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [shown, md, onShow])

  const details = shown && (
    <Details
      show={shown}
      meta={metas.get(shown.key)}
      panel={md}
      onWatch={() => { if (!md) closing(); afterModal(() => onWatch(shown)) }}
      onRemove={() => { closing(); onRemove(shown) }}
      onSearch={t => { if (!md) closing(); afterModal(() => onSearch(t)) }}
    />
  )
  const posters: ReactNode[] = shows.map((s, i) => (
    <ShowCard
      key={s.key}
      shape="bare"
      name={s.name}
      verb="Open"
      picture={posterOf(metas.get(s.key), s.poster_url, i ? 'w342' : 'w780')}
      selecting={selecting}
      picked={picked.has(s.key)}
      expanded={selecting ? undefined : i === at}
      className={i ? '' : 'col-span-2 row-span-2'}
      onPick={() => onPick(s.key)}
      onOpen={() => onShow(i === at ? null : s.key)}
      onActions={to => onActions(s, to)}
    />
  ))
  if (shown && md) posters.splice(panelAfter(at, shows.length, columns), 0,
    <section key="panel" aria-label={shown.name} className="relative col-span-full my-2 rounded-box border border-base-content/12 bg-base-200 p-5">
      {details}
      <button type="button" onClick={closing} aria-label="Close" className="btn btn-ghost btn-square btn-sm absolute right-2 top-2">{sheetIcon.remove}</button>
    </section>)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <span className="text-sm text-base-content/70">In your own order</span>
        {shows.length > 1 && !selecting && (
          <button type="button" onClick={onArrange} className="hit relative flex items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 4v16M4.5 7.5L8 4l3.5 3.5M16 20V4M12.5 16.5L16 20l3.5-3.5" /></svg>
            Arrange
          </button>
        )}
      </div>
      <div className="grid gap-1.25" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>{posters}</div>
      <BottomSheet title={shown?.name ?? 'Favourite'} open={!!shown && !md} onClose={closing} heading={false} className="overflow-hidden !pt-0">
        {details}
      </BottomSheet>
    </div>
  )
}

function Details({ show, meta, panel, onWatch, onRemove, onSearch }: {
  show: Saved
  meta?: TmdbMeta
  /** Beside each other under the wall, rather than on top of each other in a sheet. */
  panel: boolean
  onWatch: () => void
  onRemove: () => void
  onSearch: (title: string) => void
}) {
  const facts = [meta?.rating && `★ ${meta.rating.toFixed(1)}`, meta?.year, show.film ? 'Film' : 'Series', show.watchedAt && `Last watched ${relativeTime(show.watchedAt)}`].filter(Boolean).join(' · ')
  const picture = wide(meta, panel ? 'w780' : 'w1280') || show.poster_url
  const like = (meta?.recommendations ?? []).filter(r => r.poster_url).slice(0, panel ? 5 : 4)
  return (
    <div className={panel ? 'grid items-center gap-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)_minmax(0,1.4fr)]' : ''}>
      <div className={panel ? '' : 'relative -mx-4 mb-4'}>
        {picture && <Poster url={picture} className={`aspect-video w-full bg-base-300 ${panel ? 'rounded-box' : ''}`} />}
        {!panel && <span className="absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-base-200 to-transparent" aria-hidden="true" />}
      </div>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-balance">{show.name}</h2>
        <p className="mt-1 text-sm text-base-content/70">{facts}</p>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={onWatch} className={`btn btn-primary h-12 gap-2 ${panel ? 'px-7' : 'flex-1'}`}>{sheetIcon.play}{show.state === 'new' ? 'Watch' : show.state === 'started' ? 'Resume' : 'Watch again'}</button>
          <button type="button" onClick={onRemove} aria-label={`Remove ${show.name} from Favourites`} title="Remove from Favourites" className="btn btn-square h-12 w-13 text-primary [&_svg]:fill-current [&_svg]:h-5 [&_svg]:w-5">{sheetIcon.favourite}</button>
        </div>
      </div>
      {like.length > 0 && (
        <div className={panel ? 'md:col-span-2 xl:col-span-1' : 'mt-5'}>
          <h3 className="mb-2.5 text-sm font-medium text-base-content/80">More like this</h3>
          <ul className={`grid gap-2 ${panel ? 'grid-cols-5' : 'grid-cols-4'}`}>
            {like.map(r => (
              <li key={`${r.kind}-${r.tmdb_id}`}>
                <button type="button" onClick={() => onSearch(r.title)} aria-label={`Search for ${r.title}`} title={r.title} className="block w-full rounded-field">
                  <Poster url={r.poster_url} className="aspect-2/3 w-full rounded-field bg-base-300 ring-1 ring-base-content/8 hover:ring-primary/60" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
