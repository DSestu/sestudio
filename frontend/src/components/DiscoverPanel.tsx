import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CatalogCard, CatalogInfo, CatalogValues, FilterField, SeasonCard, Shelf } from '../api'
import { discoverCatalog, getCatalogSchema, getShelves } from '../api'
import type { MediaCardItem } from './MediaCard'
import { setCheckSources, useCheckSources } from '../checkSources'
import { setLibraryLayout, useLibraryLayout } from '../libraryLayout'
import { useTitlesMeta, type TitleRef } from '../useTitlesMeta'
import { currentParams, patchParams } from '../nav'
import BrowseList from './BrowseList'
import CatalogFilters from './discover/CatalogFilters'
import { goToPlace, keepPlace, placeHere, type Fetched } from './discover/place'
import SourceMark from './discover/SourceMark'
import SourcePicker from './discover/SourcePicker'
import { landingValues, matchOf, offered, setValues as setFilters, valueOf, withValue } from './discover/values'
import WaysOut from './discover/WaysOut'
import LayoutToggle from './LayoutToggle'
import MediaRow from './MediaRow'
import PosterGrid from './PosterGrid'
import { saveEntry } from './resultMeta'
import SaveToggles from './SaveToggles'

/** URL params the search view owns; every other one is a catalogue filter. */
const RESERVED = new Set(['q', 'from', 'to', 'cat', 'all', 'only'])

interface Props {
  catalogs: CatalogInfo[]
  catalogId: string
  /** A site's own title: open it directly. */
  onOpenCard: (card: SeasonCard) => void
  /** A title only described by the catalogue: search the sites for it. */
  onSearchTerm: (term: string, year?: number) => void
}

/** A badge date as read on a card: the hour for a time later today (an
 *  episode airing), else "Nov 3", with the year only when it isn't this one. */
function day(iso: string): string {
  const d = new Date(iso.length > 10 ? iso : `${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  const now = new Date()
  if (iso.length > 10 && d.toDateString() === now.toDateString()) {
    return `Today ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
  }
  const sameYear = d.getFullYear() === now.getFullYear()
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

/**
 * Discovery for one catalogue, drawn from the filters it declares: shelves
 * while nothing is chosen, a filtered grid once anything is. Filters live in
 * the URL, so back, reload and deep links land on the same list.
 */
export default function DiscoverPanel({ catalogs, catalogId, onOpenCard, onSearchTerm }: Props) {
  // Back from a title: the list as it was left, not its first page again.
  const [place] = useState(placeHere)
  const panel = useRef<HTMLElement>(null)
  useLayoutEffect(() => { if (place && panel.current) goToPlace(panel.current, place) }, [place])

  const [values, setValues] = useState<CatalogValues>(() => {
    if (place) return place.values
    const seeded: CatalogValues = {}
    currentParams().forEach((v, k) => { if (!RESERVED.has(k)) seeded[k] = v })
    return seeded
  })
  // "See all" on a shelf whose filters are all defaults still means the grid.
  const [seeAll, setSeeAll] = useState(() => currentParams().has('all'))
  const [schema, setSchema] = useState<{ key: string; fields: FilterField[] } | null>(place?.schema ?? null)
  const fields = schema?.fields ?? []
  // Films and Series have shelves of their own; any other filter means the
  // list. Only the schema tells which is which.
  const landing = landingValues(fields, values)
  const browsing = seeAll || Object.keys(landing).length < Object.keys(values).length
  const decided = schema !== null || Object.keys(values).length === 0
  const [shelves, setShelves] = useState<{ key: string; rows: Shelf[] } | null>(place?.shelves ?? null)
  const [fetched, setFetched] = useState<Fetched | null>(place?.fetched ?? null)
  const [error, setError] = useState('')
  // Bumped by Retry, to re-run whichever fetch failed.
  const [attempt, setAttempt] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const layout = useLibraryLayout().browse
  const checking = useCheckSources()
  // The sources that left a check unanswered, named beside the switch.
  const [silent, setSilent] = useState<string[]>([])
  const addSilent = useCallback((names: string[]) => {
    setSilent(prev => (names.every(n => prev.includes(n)) ? prev : [...new Set([...prev, ...names])]))
  }, [])

  const open = (c: CatalogCard) => {
    if (panel.current) keepPlace(panel.current, { values, schema, shelves, fetched })
    if (c.open.card) onOpenCard(c.open.card)
    else if (c.open.search) onSearchTerm(c.open.search.term, c.open.search.year || undefined)
  }

  const item = (c: CatalogCard): MediaCardItem => ({
    key: c.key,
    title: c.title,
    // An announced title is dated to the day: the year alone would not say how far off it is.
    subtitle: c.badge ? day(c.badge) : c.year ? String(c.year) : undefined,
    rating: c.rating || undefined,
    genres: c.genres,
    poster_url: c.poster_url,
    onClick: () => open(c),
    // Only a site's own title can be saved: a TMDB card has no page to reopen.
    actions: c.open.card && <SaveToggles size="sm" entry={saveEntry(c.open.card, c.poster_url)} />,
  })

  // Not while a new list is on its way: the checks still waiting are for nothing.
  const mark = (c: CatalogCard) => checking && current && c.open.search && (
    <SourceMark key={c.key} title={c.open.search.term} year={c.open.search.year} film={c.open.search.film} onSilent={addSilent} />
  )

  // Only the fields marked `reload` change the schema itself (TMDB's genres
  // differ between films and series); every other change keeps it.
  const reloadKeys = schema?.fields.filter(f => f.reload).map(f => f.key) ?? []
  const schemaKey = reloadKeys.map(k => values[k] ?? '').join('|')
  useEffect(() => {
    let cancelled = false
    getCatalogSchema(catalogId, values)
      .then(fields => {
        if (cancelled) return
        setSchema({ key: schemaKey, fields })
        // Drop what the catalogue no longer offers (a genre of the other kind,
        // a parameter left over from another catalogue).
        setValues(prev => {
          const next = offered(fields, prev)
          return JSON.stringify(next) === JSON.stringify(prev) ? prev : next
        })
      })
      .catch(e => { if (!cancelled) setError(String(e.message ?? e)) })
    return () => { cancelled = true }
    // values are read for the reload fields only, which schemaKey captures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogId, schemaKey, attempt])

  const valuesKey = JSON.stringify(values)

  // Persist into the URL, clearing every filter no longer set.
  const sheetOpenedAt = useRef<string | null>(null)
  useEffect(() => {
    const write = () => {
      const gone = [...currentParams().keys()].filter(k => !RESERVED.has(k)).map(k => [k, undefined])
      patchParams({ ...Object.fromEntries(gone), ...values, cat: catalogId, all: seeAll ? '1' : undefined })
    }
    write()
    // Closing the filters sheet steps back over the history entry it pushed,
    // which restores the URL from before the sheet opened: write it again. Any
    // other step back is a real one, whose URL is the one to keep.
    const reassert = () => {
      if (window.location.hash !== sheetOpenedAt.current) return
      sheetOpenedAt.current = null
      write()
    }
    window.addEventListener('popstate', reassert)
    return () => window.removeEventListener('popstate', reassert)
  }, [values, seeAll, catalogId])

  useEffect(() => {
    if (!decided || browsing || shelves?.key === valuesKey) return
    let cancelled = false
    getShelves(catalogId, values)
      .then(rows => { if (!cancelled) setShelves({ key: valuesKey, rows }) })
      .catch(e => { if (!cancelled) setError(String(e.message ?? e)) })
    return () => { cancelled = true }
    // valuesKey captures every field of values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogId, decided, browsing, shelves, valuesKey, attempt])

  useEffect(() => {
    if (!decided || !browsing || fetched?.key === valuesKey) return
    let cancelled = false
    discoverCatalog(catalogId, values, 1)
      .then(res => {
        if (!cancelled) setFetched({ key: valuesKey, cards: res.cards, page: res.page, hasMore: res.has_more, note: res.note, count: res.total_label ?? '' })
      })
      .catch(e => { if (!cancelled) setError(String(e.message ?? e)) })
    return () => { cancelled = true }
    // valuesKey captures every field of values; fetched is only read, so as not
    // to ask again for the list Back brought.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogId, valuesKey, decided, browsing, attempt])
  const current = fetched?.key === valuesKey ? fetched : null

  // A site's own cards are matched on TMDB, whose rating then leads: the
  // sites rate titles on scales of their own, when at all. TMDB's catalogue
  // exists exactly when a key is set, and its cards are TMDB's already.
  const matchOnTmdb = catalogId !== 'tmdb' && catalogs.some(c => c.id === 'tmdb')
  const shown = browsing ? fetched?.cards ?? [] : shelves?.rows.flatMap(s => s.cards) ?? []
  const refs: TitleRef[] = shown.flatMap(c =>
    c.open.card ? [{ key: c.key, name: c.open.card.series_name, isFilm: c.open.card.is_film }] : [],
  )
  const metas = useTitlesMeta(refs, matchOnTmdb, true)
  const enrich = (c: CatalogCard): CatalogCard => {
    const meta = metas.get(c.key)
    if (!meta) return c
    return {
      ...c,
      rating: meta.rating || c.rating,
      genres: c.genres.length ? c.genres : meta.genres,
      overview: c.overview || meta.overview,
    }
  }

  const inflight = useRef(false)
  async function loadMore() {
    if (!current?.hasMore || inflight.current) return
    inflight.current = true
    setLoadingMore(true)
    try {
      const res = await discoverCatalog(catalogId, values, current.page + 1)
      setFetched(prev => prev && prev.key === valuesKey
        ? { ...prev, cards: [...prev.cards, ...res.cards], page: res.page, hasMore: res.has_more }
        : prev)
    } catch {
      // The sentinel retries on the next scroll.
    } finally {
      inflight.current = false
      setLoadingMore(false)
    }
  }
  const loadMoreRef = useRef(loadMore)
  useEffect(() => { loadMoreRef.current = loadMore })

  // Infinite scroll: the sentinel below the grid triggers the next page as it
  // approaches the viewport.
  const observer = useRef<IntersectionObserver | null>(null)
  const sentinelRef = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (!el) return
    observer.current = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) void loadMoreRef.current() },
      { rootMargin: '600px' },
    )
    observer.current.observe(el)
  }, [])

  function change(next: CatalogValues) {
    setError('')
    setSilent([])
    setValues(next)
  }

  function showShelves() {
    setSeeAll(false)
    // Else the next list would open on this one's posters.
    setFetched(null)
    change(landing)
  }

  function openShelf(shelf: Shelf) {
    setSeeAll(true)
    setFetched(null)
    change(fields.reduce((v, f) => (f.key in shelf.values ? withValue(v, f, shelf.values[f.key]) : v), {} as CatalogValues))
  }

  const match = matchOf(fields)
  const anySet = setFilters(fields, values).length > 0
  // What was there stays, dimmed and out of reach, until its successor arrives.
  const waiting = (stale: boolean) => ({
    'aria-busy': stale,
    inert: stale,
    className: `transition-opacity duration-150 ${stale ? 'opacity-40' : ''}`,
  })
  const label = catalogs.find(c => c.id === catalogId)?.label ?? catalogId

  return (
    <section ref={panel} aria-label={`Discover ${label}`} className="flex flex-col gap-4">
      {/* Phones have no rail to list catalogues in, so they switch here. */}
      <SourcePicker catalogs={catalogs} catalogId={catalogId} />

      {fields.length > 0 && (
        <CatalogFilters
          fields={fields}
          values={values}
          onChange={change}
          onClear={showShelves}
          count={current?.count ?? ''}
          onOpenSheet={() => { sheetOpenedAt.current = window.location.hash }}
        />
      )}

      {/* Always here, so that a new count is read out. */}
      <p role="status" className="sr-only">
        {browsing && current ? current.count || (current.cards.length ? '' : 'Nothing matches these filters.') : ''}
      </p>

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 py-10 text-sm text-base-content/60">
          Couldn't load {label}: {error}
          <button onClick={() => { setError(''); setAttempt(a => a + 1) }} className="btn btn-sm">
            Retry
          </button>
        </div>
      ) : !browsing ? (
        shelves === null ? (
          <Spinner />
        ) : (
          <div {...waiting(shelves.key !== valuesKey)}>
            <div className="flex flex-col gap-8">
              {shelves.rows.map(s => (
                <MediaRow
                  key={s.id}
                  title={s.title}
                  items={s.cards.map(c => item(enrich(c)))}
                  onSeeAll={() => openShelf(s)}
                />
              ))}
            </div>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-h-8">
            {fetched?.count && (
              <p className={`text-lg font-semibold tabular-nums ${current ? '' : 'opacity-40'}`} aria-hidden="true">{fetched.count}</p>
            )}
            {match && (
              <label className="flex items-center gap-2 text-sm text-base-content/70 max-md:hidden">
                Match
                <select
                  value={valueOf(match.field, values)}
                  onChange={e => change(withValue(values, match.field, e.target.value))}
                  className="select select-sm w-auto text-base-content"
                >
                  {match.ways.map(w => <option key={w.value} value={w.value}>{w.label}</option>)}
                </select>
              </label>
            )}
            <button onClick={showShelves} className="btn btn-ghost btn-sm max-md:h-11 -mx-3 text-base-content/80">
              {anySet ? 'Clear all' : <><span aria-hidden="true">←</span> Shelves</>}
            </button>
            {fetched?.cards.some(c => c.open.search) && (
              <label className="flex items-center gap-2 text-sm cursor-pointer max-md:min-h-11">
                <input
                  type="checkbox"
                  role="switch"
                  className="toggle toggle-primary toggle-sm"
                  checked={checking}
                  onChange={e => { setSilent([]); setCheckSources(e.target.checked) }}
                />
                Check my sources
              </label>
            )}
            {checking && silent.length > 0 && (
              <p role="status" className="text-sm text-warning">{new Intl.ListFormat('en').format(silent)} didn't answer</p>
            )}
            {/* A phone shows posters; one that was left on details can still go back. */}
            <div className={`ml-auto ${layout === 'detail' ? '' : 'max-md:hidden'}`}>
              <LayoutToggle layout={layout} onChange={next => setLibraryLayout('browse', next)} />
            </div>
          </div>
          {fetched?.note && <p className="-mt-2 text-xs text-base-content/70">{fetched.note}</p>}
          {!fetched ? (
            <Spinner />
          ) : (
            <div {...waiting(!current)}>
              {fetched.cards.length > 0 ? (
                layout === 'detail'
                  ? <BrowseList cards={fetched.cards.map(enrich)} onSelect={open} mark={mark} />
                  : <PosterGrid items={fetched.cards.map(c => ({ ...item(enrich(c)), mark: mark(c) }))} />
              ) : fetched.count ? (
                <WaysOut
                  key={fetched.key}
                  catalogId={catalogId}
                  fields={fields}
                  values={JSON.parse(fetched.key)}
                  count={fetched.count}
                  onChange={change}
                  onClear={showShelves}
                />
              ) : (
                <p className="text-sm text-base-content/70 py-8 text-center">Nothing matches these filters.</p>
              )}
            </div>
          )}
          {current?.hasMore && current.cards.length > 0 && (
            <div ref={sentinelRef} className="flex justify-center py-4" aria-hidden="true">
              {loadingMore && <span className="loading loading-spinner loading-sm text-base-content/40" />}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function Spinner() {
  return (
    <div className="flex justify-center py-12" aria-busy="true" aria-label="Loading titles">
      <span className="loading loading-spinner loading-md text-base-content/40" />
    </div>
  )
}
