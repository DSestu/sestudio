import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import type { CatalogInfo, SeasonCard, VideoInfo } from '../../api'
import { videoSeasonCard } from '../../api'
import type { Kind, MergeOptions, RecentSearch } from '../../titleSearch'
import { KINDS, PREVIEW_ROWS, SEARCH_FIELD, TITLE_KINDS, clearRecentSearches, isTitleKind, useRecentSearches, useTitleSearch } from '../../titleSearch'
import { KindChips, OptionsButton, RecentSearchList, SearchIcon, TitleResults } from './SearchParts'
import LinkCard from './LinkCard'
import { LINK_WAIT_MS, linkSource, useLink } from '../../videoLinks'
import { submitSearch } from '../../privateMode'

interface Props {
  catalogs: CatalogInfo[]
  merge: MergeOptions
  /** The results page's query and kind, which the bar shows; '' elsewhere. */
  query: string
  kind: Kind
  onOpenCard: (card: SeasonCard) => void
  onSearch: (term: string, kind: Kind) => void
}

const RESULTS_ID = 'desktop-search-results'
const RECENT_ID = 'desktop-search-recent'

/**
 * The desktop's search: a bar pinned above every page that opens in place —
 * the field grows a panel downward. Empty, it lists recent searches; typed, its
 * first row is the full results page (what Enter does), then a few titles.
 */
export default function DesktopSearch({ catalogs, merge, query, kind: pageKind, onOpenCard, onSearch }: Props) {
  const [text, setText] = useState(query)
  // The preview lists titles, so a People or Videos page previews every kind.
  const [kind, setKind] = useState<Kind>(isTitleKind(pageKind) ? pageKind : 'all')
  const [open, setOpen] = useState(false)
  // Typed: 0 is the results page, i the (i-1)th title. Empty: the ith recent.
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const q = text.trim()
  // A pasted link gets a card to play it, not a title search.
  const linkSite = linkSource(q)
  const link = useLink(open && linkSite ? q : null, LINK_WAIT_MS)
  const search = useTitleSearch(open && !linkSite ? q : '', kind, merge, catalogs.some(c => c.id === 'tmdb'))
  const recent = useRecentSearches()
  const rowCount = linkSite ? 0 : q ? 1 + Math.min(search.cards.length, PREVIEW_ROWS) : recent.length

  // Ctrl K (or Ctrl F, which used to focus the old bar) from anywhere.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !['k', 'f'].includes(e.key.toLowerCase())) return
      if (!window.matchMedia('(min-width: 768px)').matches) return
      e.preventDefault()
      setOpen(true)
      // The field may only now be mounted (no bar on the player).
      requestAnimationFrame(() => { input.current?.focus(); input.current?.select() })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const close = () => { setOpen(false); input.current?.blur() }
  const seeAll = () => { if (q) { close(); onSearch(q, kind) } }
  const openCard = (card: SeasonCard) => { close(); onOpenCard(card) }
  const pickRecent = (r: RecentSearch) => { close(); onSearch(r.term, r.kind) }
  const playLink = (v: VideoInfo) => openCard(videoSeasonCard(v))

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, rowCount - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
    // ←/→ switch the preview's kind; with Ctrl or Shift they still move or select text.
    else if (q && !linkSite && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      const i = TITLE_KINDS.findIndex(k => k.value === kind)
      setKind(TITLE_KINDS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TITLE_KINDS.length) % TITLE_KINDS.length].value)
      setActive(0)
    }
    else if (e.key === 'Enter') {
      e.preventDefault()
      const ctrl = e.ctrlKey || e.metaKey
      const normal = () => {
        if (!q) { if (recent[active]) pickRecent(recent[active]); return }
        if (linkSite) { if (link.info) playLink(link.info); return }
        const card = active > 0 ? search.cards[active - 1] : undefined
        if (card && !ctrl) openCard(card)
        else seeAll()
      }
      if (!q || linkSite) normal()
      else void submitSearch(text, normal, () => { setText(''); close() })
    }
  }

  const onResults = query !== ''

  const field = (
    <div className="relative flex-1 min-w-[min(30rem,100%)] max-w-[53.75rem]">
      <div className={`${SEARCH_FIELD} ${open ? 'rounded-b-none border-b-base-300' : ''}`}>
        <SearchIcon />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={q ? RESULTS_ID : RECENT_ID}
          aria-activedescendant={open && active < rowCount ? `${q ? RESULTS_ID : RECENT_ID}-${active}` : undefined}
          aria-label="Search films, series and anime on every source"
          placeholder="Search titles, or paste any video link"
          value={text}
          onChange={e => { setText(e.target.value); setActive(0); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="grow bg-transparent outline-none text-sm min-w-0"
        />
        <kbd className="kbd kbd-sm shrink-0 whitespace-nowrap">{open ? 'Esc' : 'Ctrl K'}</kbd>
      </div>
      {/* Stays mounted so it can animate both ways: it slides down out of the
          field and sharpens from a blur, as the desktop Discover panel does. */}
      <div
        inert={!open}
        className={`absolute left-0 right-0 top-full z-10 max-h-[70dvh] overflow-y-auto overscroll-contain rounded-b-box border-2 border-t-0 border-primary/80 bg-base-200 p-2 shadow-2xl transition-[opacity,translate,filter] ease-smooth motion-reduce:translate-y-0 motion-reduce:[filter:none] motion-reduce:duration-[120ms] ${
          open ? 'duration-300 [filter:none]' : 'duration-200 opacity-0 -translate-y-2 pointer-events-none [filter:blur(10px)]'
        }`}
      >
        {linkSite ? (
          <LinkCard link={link} url={q} source={linkSite} onPlay={playLink} />
        ) : q ? (
          <TitleResults
            search={search}
            query={q}
            kind={kind}
            onKind={k => { setKind(k); setActive(0); input.current?.focus() }}
            listId={RESULTS_ID}
            active={active}
            onActive={setActive}
            onOpen={openCard}
            onSeeAll={seeAll}
            onSeeVideos={() => { close(); onSearch(q, 'videos') }}
            enterHint
            footer={
              <span className="flex items-center gap-3 text-xs text-base-content/50">
                <span><kbd className="kbd kbd-xs">↓</kbd> titles</span>
                <span><kbd className="kbd kbd-xs">Enter</kbd> open</span>
              </span>
            }
          />
        ) : (
          <RecentSearchList
            items={recent}
            listId={RECENT_ID}
            active={active}
            onActive={setActive}
            onPick={pickRecent}
            onClear={() => { clearRecentSearches(); input.current?.focus() }}
          />
        )}
      </div>
    </div>
  )

  return (
    <>
      {/* Stays mounted so the dimming fades out as well as in. */}
      <div
        aria-hidden="true"
        onClick={close}
        className={`fixed inset-0 z-0 bg-black/45 transition-opacity ease-smooth motion-reduce:duration-[120ms] ${
          open ? 'duration-300' : 'duration-200 opacity-0 pointer-events-none'
        }`}
      />
      <div className="relative z-10 flex items-center gap-4 h-16">
        {field}
        {onResults ? (
          <>
            <KindChips value={pageKind} onChange={k => onSearch(query, k)} kinds={KINDS} />
            <OptionsButton />
          </>
        ) : (
          <span className="min-w-0 truncate text-xs text-base-content/40">
            on {catalogs.filter(c => c.id !== 'tmdb').length} sources{catalogs.some(c => c.id === 'tmdb') ? ' + TMDB' : ''}
          </span>
        )}
      </div>
    </>
  )
}
