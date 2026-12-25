import { useEffect, useRef, useState } from 'react'
import type { SeasonCard } from '../api'
import { cachedSearch, searchSeasonsCached, videoSeasonCard } from '../api'
import LinkCard from './search/LinkCard'
import { LINK_WAIT_MS, linkSource, useLink } from '../videoLinks'
import ResponsiveModal from './ResponsiveModal'
import { submitSearch } from '../privateMode'

interface Props {
  /** Called with the results and the query they belong to ('' when cleared). */
  /** `failed`: no source answered, which is not the same as nothing found. */
  onResults: (cards: SeasonCard[], query: string, failed?: boolean) => void
  /** Called with what there is so far each time a source answers. */
  onPartial: (cards: SeasonCard[], query: string) => void
  /** Externally-driven query (e.g. clicking a browse-row card). */
  term?: string | null
  /** Open a pasted link in the watch view. */
  onOpenLink?: (card: SeasonCard) => void
}

export default function SearchBar({ onResults, onPartial, term, onOpenLink }: Props) {
  const [query, setQuery] = useState(term ?? '')
  // A pasted link opens a sheet to play it instead of a search.
  const linkSite = onOpenLink ? linkSource(query) : null
  const link = useLink(linkSite ? query.trim() : null, LINK_WAIT_MS)

  // Adopt an externally-set term (render-phase, so it lands in the same pass).
  const [prevTerm, setPrevTerm] = useState(term)
  if (term !== prevTerm) {
    setPrevTerm(term)
    if (term) setQuery(term)
  }
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const onResultsRef = useRef(onResults)
  const onPartialRef = useRef(onPartial)
  useEffect(() => { onResultsRef.current = onResults; onPartialRef.current = onPartial })

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Hidden on desktop, where the pinned search bar answers the shortcut.
      if ((e.ctrlKey || e.metaKey) && e.key === 'f' && inputRef.current?.offsetParent) {
        e.preventDefault()
        inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    const q = query.trim()
    if (!q || linkSite) { onResultsRef.current([], ''); return }
    const cached = cachedSearch(q)
    if (cached) { onResultsRef.current(cached, q); return }
    // A search left behind by more typing must not replace the newer one's results.
    let stale = false
    timer.current = setTimeout(async () => {
      setLoading(true)
      try {
        const results = await searchSeasonsCached(q, cards => { if (!stale) onPartialRef.current(cards, q) })
        if (stale) return
        setError(null)
        onResultsRef.current(results, q)
      } catch {
        if (stale) return
        setError('Search failed — is the server reachable?')
        onResultsRef.current([], q, true)
      }
      setLoading(false)
    }, 300)
    return () => {
      stale = true
      setLoading(false)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [query, linkSite])

  return (
    <div>
      <div className="relative">
        <svg
          className="pointer-events-none absolute z-10 left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-primary"
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          placeholder="Search, or paste any video link"
          aria-label="Search series or films"
          value={query}
          onChange={e => { setQuery(e.target.value); setError(null) }}
          onKeyDown={e => { if (e.key === 'Enter' && query.trim() && !linkSite) void submitSearch(query, () => {}, () => setQuery('')) }}
          className="input w-full h-12 sm:h-14 pl-12 pr-12 text-base sm:text-lg rounded-box border-2 border-primary/80 ring-4 ring-primary/15 focus-within:border-primary"
        />
        {loading && (
          <span className="absolute right-4 top-1/2 -translate-y-1/2 loading loading-spinner loading-sm text-base-content/50" aria-label="Searching" />
        )}
      </div>
      {error && (
        <p role="alert" className="text-error text-sm mt-2">{error}</p>
      )}
      {linkSite && onOpenLink && (
        <ResponsiveModal onClose={() => setQuery('')} boxClassName="max-w-lg">
          <LinkCard
            link={link}
            url={query}
            source={linkSite}
            onPlay={v => { setQuery(''); onOpenLink(videoSeasonCard(v)) }}
          />
        </ResponsiveModal>
      )}
    </div>
  )
}
