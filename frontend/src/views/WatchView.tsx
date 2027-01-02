import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type RefObject } from 'react'
import { useMedia } from '../useMedia'
import { togglePlaylistCollapsed, usePlaylistCollapsed } from '../playlistCollapsed'
import type {
  AppSettings, DownloadItem, DownloadJob, DownloadedFile, EpisodeDetail, SeasonDetail,
} from '../api'
import type { DownloadedTrack, StreamSubtitle } from '../api'
import {
  DOWNLOADED_SOURCE, FOLDER_SOURCE, downloadedFileUrl,
  downloadedTracks, WEB_SOURCE, wakeVoices,
} from '../api'
import { pickHost } from '../downloadPrefs'
import { keyOf, type Pick, type TrackSeason } from '../downloadPicks'
import { VIDEO_SOURCES } from '../sourceLook'
import { channelHref, linkHost, useLink } from '../videoLinks'
import { videoSeasonCard, type VideoInfo } from '../api'
import EmptyState from '../components/EmptyState'
import SaveToggles from '../components/SaveToggles'
import WatchToggle from '../components/WatchToggle'
import PageHeader from '../components/PageHeader'
import SwipeTabs from '../components/SwipeTabs'
import TitleHeader from '../components/season/TitleHeader'
import BottomSheet from '../components/watch/BottomSheet'
import MissingVersions from '../components/watch/MissingVersions'
import { useTvNow } from '../tvNow'
import DownloadPanel from '../components/watch/DownloadPanel'
import EpisodeList from '../components/watch/EpisodeList'
import PlaylistRail from '../components/watch/PlaylistRail'
import { useFinePointer } from '../useFinePointer'
import ExploreHere from '../components/watch/ExploreHere'
import UpNext from '../components/watch/UpNext'
import { useVideoNext } from '../useVideoNext'
import OutputSwitcher from '../components/watch/OutputSwitcher'
import PlaybackPanel from '../components/watch/PlaybackPanel'
import Popover from '../components/watch/Popover'
import SourcesPanel from '../components/watch/SourcesPanel'
import WhereSwitch from '../components/watch/WhereSwitch'
import DropCard from '../components/watch/DropCard'
import VideoPane from '../components/watch/VideoPane'
import PictureAura from '../components/watch/PictureAura'
import Versions from '../components/watch/Versions'
import { listingKey, useAlternateSources } from '../useAlternateSources'
import { otherPages } from '../titlePages'
import type { SourceListing } from '../useSourceListings'
import { useSourceListings } from '../useSourceListings'
import type { ShowSeason } from '../useShowSeasons'
import { pickUp } from '../mediaItems'
import { useShowSeasons } from '../useShowSeasons'
import { useSeasonLists } from '../useSeasonLists'
import { InPortal, OutPortal } from '../reversePortal'
import { isDocumentPiPSupported, openDocumentPiP } from '../documentPiP'
import { closePiP, usePiPWindow } from '../pipSession'
import type { PortalNode } from '../portalNode'
import { useSeasonDetail } from '../components/season/useSeasonDetail'
import type { Navigate } from '../nav'
import { DOWNLOADED_PROVIDER, orderProviders, playbackOrder, type PlayableEpisode } from '../providers'
import { useProviderSources } from '../useProviderSources'
import { rivalsOf, type Entrant } from '../sourceRace'
import { useBrowserFps, useBrowserQuality, useBrowserSpeed, useTvFps, useTvQuality } from '../browserFps'
import { pickVoices, useVoicesAsk, useVoicesState } from '../aiVoices'
import { getBrowserSession, sameEpisode, useCastSession } from '../playbackSession'
import {
  fileFor, fmtSize, isSlowed, langsFor, originalFor, sanitizeName, titleFor, UNKNOWN_LANG, useDownloadedLibrary, versionOf, versionsOf,
  renumbered,
} from '../downloadedLibrary'
import { useStorages } from '../storageChoice'
import { browseFile, mediaKey } from '../browsePath'
import { useBrowserPlayerControls } from '../browserPlayerControls'
import { useTitleRun } from '../useTitleRun'
import { useTmdb } from '../useTmdb'
import { shuffleOrder, nextInOrder } from '../shuffleOrder'
import { useShuffle } from '../useShuffle'
import { episodeKey, ownKey, setWatched, useWatchState, watchKey } from '../watchState'

/** Stable reference — useProviderSources resets on embedUrls identity change. */
const NO_EMBEDS: Record<string, string> = {}

/** Stable reference for the same reason: the local source is memoised on its
 *  subtitle list, and a fresh [] each render would restart playback. */
const NO_SUBTITLES: StreamSubtitle[] = []
const NO_AUDIO: DownloadedTrack[] = []
const NO_ROWS: { label: string; on: boolean }[] = []

// The phone's version of what the desktop shows around the player, one job per
// tab; the playback settings and the sources are sheets (docs/SPEC-below-player.md).
const MOBILE_TABS = ['episodes', 'about'] as const
type MobileTab = (typeof MOBILE_TABS)[number]
/** A film or a video has no episodes to list. */
const SINGLE_TABS = ['about'] as const
/** Set while the sources are open across a site switch (session only). */
const SOURCES_OPEN_KEY = 'watch.sourcesOpen'
/** The language order, the same on every site. */
const LANG_ORDER = ['vf', 'vfq', 'vostfr', 'vosta', 'vo']
/** What the language toggle offers: French audio, or original audio with subtitles. */
const LANG_CATS = [
  { id: 'vf', label: 'VF', codes: ['vf', 'vfq'] },
  { id: 'vost', label: 'VOST', codes: ['vostfr', 'vosta', 'vo'] },
]
const catOf = (lang: string) => LANG_CATS.find(c => c.codes.includes(lang))
const useWide = () => useMedia('(min-width: 64rem)')

/** Brings the player to the top of the phone, with room at the page's end to do
 *  so on a short page. Mounted ahead of the sheet, which then opens under it. */
function PlayerToTop({ column }: { column: RefObject<HTMLElement | null> }) {
  useLayoutEffect(() => { column.current?.scrollIntoView({ block: 'start' }) }, [column])
  return <div aria-hidden="true" className="h-[70dvh]" />
}

interface Props {
  pageUrl: string
  /** Id of the content site serving pageUrl; absent means 'fstream'. */
  source?: string
  /** Other source pages for this title (other languages or mirrors). */
  altPageUrls?: string[]
  /** Site ids paired positionally with altPageUrls; missing entries mean 'fstream'. */
  altSources?: string[]
  /** Title identity - SeasonDetail carries neither, so the route supplies them. */
  seriesName: string
  posterUrl: string
  lang: string
  /** Episode to open on load (from a library deep-link). */
  episode?: number
  /** A folder season: the file (its path in the storage) to open at, resolved to
   *  an episode number once the folder is listed. */
  file?: string
  /** The file of a folder to go on after: the next one is opened. */
  after?: string
  /** The version on disk to open at (see `versionParam`), when a file was picked. */
  openVersion?: string
  /** Numbers the openings of this title: a higher one asks for `file` or `episode` anew. */
  ask: number
  settings: AppSettings
  /** Persist a settings change made from here (the download preference). */
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<unknown> | void
  navigate: Navigate
  /** The download queue, for what of this title is in it. */
  jobs: DownloadJob[]
  onCancelJob: (id: string) => void
  onJobsCreated: () => void
  /** False while the mini-player owns the video (this view is kept mounted but
   *  hidden). The video is only shown in the pane when visible. */
  visible: boolean
  /** Persistent host for the video element, shared with the mini-player, or
   *  null when this title is only being browsed — another title owns the
   *  player, or nothing is playing yet (settings.autoplay_on_open). */
  playerNode: PortalNode | null
  /** Ask to take over the player and start playing, optionally at an episode.
   *  Only called while browsing (playerNode === null). */
  onRequestPlayback: (episode?: number, file?: string) => void
  /** Move to another season of this show without leaving the page: the route
   *  changes and the playing title follows, but this view stays mounted.
   *  `samePlayer`: another title takes over this view, for a video's Up next:
   *  the player stays mounted, and so stays full screen. */
  onSwitchSeason: (params: Record<string, string | number | undefined>, samePlayer?: boolean) => void
}

/**
 * The watch workspace: season playlist on the left, player on the right, and
 * the output (browser / Chromecast / DLNA) switchable in place. Replaces the
 * old stack of season → player → cast modals.
 */
export default function WatchView({
  pageUrl, source: sourceProp, altPageUrls, altSources, seriesName: openedName, posterUrl: openedPoster, lang, episode, file, after, openVersion, ask,
  settings, onUpdateSettings, navigate, jobs, onCancelJob, onJobsCreated, visible, playerNode,
  onRequestPlayback, onSwitchSeason,
}: Props) {
  // Browsing vs playing: without the shared player node this view shows the
  // title and its episodes only, and probes nothing, so opening a title never
  // disturbs what is already playing.
  const playing = playerNode !== null
  // The player node is still owned by this view while popped out — the PiP
  // window only borrows where it is *mounted*. Keeping `playing` true is what
  // stops source probing and the output controls from tearing down.
  const pipWindow = usePiPWindow()
  const {
    detail, loading, error, activeLang, setActiveLang, langs,
    sourceUrl, sourceId, epLangs, epTitles,
  } = useSeasonDetail(pageUrl, lang, altPageUrls, sourceProp ?? 'fstream', altSources)
  // Up next puts another video in this view: the one before keeps its name until the
  // new page is in, or its progress would be saved under the new one's.
  const [{ seriesName, posterUrl }, setNamed] = useState({ seriesName: openedName, posterUrl: openedPoster })
  if ((seriesName !== openedName || posterUrl !== openedPoster) && (sourceUrl === pageUrl || seriesName === openedName)) {
    setNamed({ seriesName: openedName, posterUrl: openedPoster })
  }
  const isVideo = VIDEO_SOURCES.has(sourceId)
  // A folder of videos played as one season: no site, no TMDB, no watcher.
  const isFolder = sourceId === FOLDER_SOURCE
  // A web page's several videos, a season of their own (docs/SPEC-open-links.md).
  const isPage = sourceId === WEB_SOURCE && !!detail && !detail.is_film
  // The video's channel, for a way to the rest of it (the server has it cached).
  const videoLink = useLink(isVideo ? sourceUrl : null).info
  const [initializedFor, setInitializedFor] = useState<SeasonDetail | null>(null)
  const [currentNumber, setCurrentNumber] = useState<number | null>(null)
  /** The last opening taken up, and the page it was for (see `ask`). */
  const [answered, setAnswered] = useState({ ask, pageUrl })
  /** Episode the user asked for in another language, honoured once its season
   *  lands. Null outside a language switch. */
  const [pendingNumber, setPendingNumber] = useState<number | null>(null)
  const collapsed = usePlaylistCollapsed()
  // Desktop: collapsed, the playlist is a rail, and hovering it opens the list
  // over the player ("peek") with the Discover flyout's timing: open on enter,
  // close 150 ms after leaving. Pinned, it is a column again. On touch there
  // is no hover, so the rail is tapped open and a dimmed player closes it.
  const fine = useFinePointer()
  const wide = useWide()
  const [peek, setPeek] = useState(false)
  const peekTimer = useRef<number | undefined>(undefined)
  const [lastCollapsed, setLastCollapsed] = useState(collapsed)
  if (lastCollapsed !== collapsed) {
    // Pinning or folding settles the sheet either way.
    setLastCollapsed(collapsed)
    setPeek(false)
  }
  const openPeek = () => { clearTimeout(peekTimer.current); if (collapsed) setPeek(true) }
  const peekProps = fine
    ? {
        onMouseEnter: openPeek,
        onMouseLeave: () => { peekTimer.current = window.setTimeout(() => setPeek(false), 150) },
        onFocus: openPeek,
        onBlur: (e: FocusEvent<HTMLDivElement>) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPeek(false)
        },
      }
    : {}
  useEffect(() => {
    if (!peek) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPeek(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [peek])
  const [tab, setTab] = useState<MobileTab>('episodes')
  const [autoplay, setAutoplay] = useState(true)
  /** The sources: a popover under the version pill (desktop), a sheet (phone). */
  // Reopened after a site switch, which mounts a new view for the new site.
  const [sourcesOpen, setSourcesOpen] = useState(() => {
    const carried = sessionStorage.getItem(SOURCES_OPEN_KEY) === '1'
    sessionStorage.removeItem(SOURCES_OPEN_KEY)
    return carried
  })
  const sheetBox = useRef<HTMLDivElement>(null)
  /** The Playback panel: a popover on desktop, a sheet under the player on phone. */
  const [playbackOpen, setPlaybackOpen] = useState(false)
  const playbackButton = useRef<HTMLButtonElement>(null)
  /** The performance graphs under the smoothness readout. */
  /** Missing-language cards put away with "Keep watching in …", as "episode:lang". */
  const [keptLangs, setKeptLangs] = useState<string[]>([])
  const tv = useTvNow()
  const pillBox = useRef<HTMLDivElement>(null)
  /** The files on disk to choose from, in their own card at the same place. */
  const [versionsOpen, setVersionsOpen] = useState(false)
  const versionsBox = useRef<HTMLDivElement>(null)
  /** The version picked by hand, for every episode until the title is left. */
  const [version, setVersion] = useState(() => versionOf(openVersion))
  const [openedAt, setOpenedAt] = useState(openVersion)
  if (openedAt !== openVersion) { setOpenedAt(openVersion); if (openVersion) setVersion(versionOf(openVersion)) }
  const tabsBox = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState(0)
  // The source that has played, so the "Trying" banner ends as the picture starts.
  const [played, setPlayed] = useState<string | null>(null)
  /** The download panel: a popover on desktop, a sheet on a phone
   *  (docs/SPEC-download-tracks.md). The season is picked until something else is. */
  const [downloadOpen, setDownloadOpen] = useState(false)
  const downloadAnchor = useRef<HTMLButtonElement>(null)
  const [downloadPick, setDownloadPick] = useState<Pick>('season')
  const run = useTitleRun(jobs, seriesName)
  // The route carries alternates as parallel lists, so pair them back up here.
  // Keyed on strings: the arrays are rebuilt on every render by the router.
  const altKey = (altPageUrls ?? []).join('|')
  const altSrcKey = (altSources ?? []).join('|')
  const mergedSources = useMemo(() => {
    // The opened page too: another one serving the language takes its place on screen.
    const urls = [pageUrl, ...(altKey ? altKey.split('|') : [])]
    const srcs = [sourceProp, ...(altSrcKey ? altSrcKey.split('|') : [])]
    return urls.map((url, i) => ({
      page_url: url,
      source: srcs[i] || 'fstream',
      series_name: seriesName,
      poster_url: '',
      year: 0,
    }))
  }, [pageUrl, sourceProp, altKey, altSrcKey, seriesName])

  const watch = useWatchState()
  const [shuffle, setShuffle] = useShuffle()
  const season = detail?.is_film ? 0 : (detail?.season ?? 0)

  // What is on disk for this title. Read before anything decides what is
  // playable: a title opened from the downloaded library carries no embeds at
  // all, so the file *is* the only source it has.
  const library = useDownloadedLibrary()
  const downloadedTitles = useMemo(
    () => (isPage ? renumbered(library, seriesName, season, detail.episodes) : library),
    [isPage, library, seriesName, season, detail],
  )
  const downloadedTitle = titleFor(downloadedTitles, seriesName, season)
  const storages = useStorages()

  /** Playable in the language on screen: a host to resolve, or a file on disk. */
  const playableIn = (number: number, embeds: Record<string, string>, lang: string) =>
    isFolder || Object.keys(embeds).length > 0 || langsFor(downloadedTitle, number, lang).includes(lang)
  const playableHere = (e: EpisodeDetail) => playableIn(e.number, e.embed_urls, activeLang)

  // A folder opened at a file: that file's number, found now the folder is listed.
  // One opened to go on after a file: the number after that file's.
  const numberOf = (path?: string) => (path ? detail?.episodes.find(e => e.path === path)?.number : undefined)
  const last = numberOf(after)
  const asked = numberOf(file) ?? (last === undefined ? episode : last + 1)
  /** Ask for the player at an episode: by its file in a folder, whose numbers move. */
  const requestPlayback = (n?: number) =>
    onRequestPlayback(n, isFolder ? detail?.episodes.find(e => e.number === n)?.path : undefined)

  // On a (re)fetched season: back to downloading all of it, and pick the
  // episode to play — the deep-linked one, else the first playable.
  if (detail && detail !== initializedFor) {
    setInitializedFor(detail)
    const playableEps = detail.episodes.filter(playableHere)
    setDownloadPick('season')
    const wanted = pendingNumber ?? asked
    // A folder shuffled from its row has no episode to start at: any unwatched one.
    const fresh = isFolder && shuffle && wanted === undefined
      ? playableEps.filter(e => !watch[ownKeyOf(e)]?.watched)
      : []
    // Held on disk and opened with no episode asked for: where it was left.
    const left = downloadedTitle && !shuffle && wanted === undefined
      ? pickUp(playableEps, e => watch[ownKeyOf(e)])
      : undefined
    const target = left ?? (wanted !== undefined && wanted !== null
      ? playableEps.find(e => e.number >= wanted)
      : undefined) ?? (fresh.length ? fresh[Math.floor(Math.random() * fresh.length)] : playableEps[0])
    setCurrentNumber(target?.number ?? null)
    if (pendingNumber !== null) setPendingNumber(null)
  }

  // Opened again while still mounted: the listing is there already, so the block above
  // has nothing to do. Another page's listing is on its way, and picks it when it lands.
  if (ask > answered.ask || pageUrl !== answered.pageUrl) {
    setAnswered({ ask: Math.max(ask, answered.ask), pageUrl })
    const target = pageUrl === answered.pageUrl && asked !== undefined
      ? detail?.episodes.find(e => e.number >= asked) : undefined
    if (target && !isFolder && lang !== activeLang && langs.includes(lang)) {
      setPendingNumber(target.number)
      setActiveLang(lang)
    } else if (target && target.number !== currentNumber) setCurrent(target)
  }

  // A channel name is no film title: TMDB would only find a namesake. A title on
  // disk waits for the listing: only it says whether its name may be asked about.
  const named = !isVideo && !isFolder && (!!detail || sourceId !== DOWNLOADED_SOURCE)
  // On disk only: what it is called, not what its files are. A private title keeps the
  // name it is guarded by (see `privateTitles`).
  const shownName = sourceId === DOWNLOADED_SOURCE && downloadedTitle
    ? downloadedTitle.meta?.title || downloadedTitle.name || seriesName : seriesName
  const askedName = downloadedTitle?.private ? seriesName : shownName
  const meta = useTmdb(askedName, (shownName !== seriesName && downloadedTitle?.meta?.year) || 0, !!detail?.is_film, !!settings.tmdb_configured && named)

  // A film or a video is one item: no playlist, and a right column only when
  // there is something real for it (docs/SPEC-watch-page.md, A).
  // A film's similar titles sit under its About instead (docs/SPEC-below-player.md).
  const isSingle = !!detail?.is_film
  const video = isVideo && !isPage && videoLink ? { ...videoLink, page_url: sourceUrl, source: sourceId } : null
  const upNext = useVideoNext(video)
  const side = isSingle && !!video && !!(upNext.next || upNext.series || upNext.channel)
  // Something for TitleHeader to show (it renders nothing otherwise).
  const about = !!meta && !!(meta.backdrop_url || meta.overview || meta.genres.length || meta.cast.length)
  const tabs: readonly MobileTab[] = (isSingle ? SINGLE_TABS : MOBILE_TABS)
    .filter(t => t !== 'about' || about)
  const shownTab: MobileTab = tabs.includes(tab) ? tab : tabs[0]
  const cardParams = (c: ReturnType<typeof videoSeasonCard>) =>
    ({ u: c.page_url, t: c.series_name, p: c.poster_url, lang: activeLang, src: c.source })
  const openCard = (c: ReturnType<typeof videoSeasonCard>) => navigate('watch', cardParams(c))
  const openVideo = (v: VideoInfo) => openCard(videoSeasonCard(v))
  // Up next takes the player along: only opened, it would be browsed while the ended video holds it.
  const playVideo = (v: VideoInfo) => onSwitchSeason(cardParams(videoSeasonCard(v)), true)
  const playVideoRef = useRef(playVideo)
  playVideoRef.current = playVideo

  const {
    sources: siteSources,
    loading: siteSourcesLoading,
    ensureLoaded: loadSiteSources,
  } = useAlternateSources({
    seriesName,
    season,
    isFilm: !!detail?.is_film,
    source: sourceId,
    pageUrl: sourceUrl,
    tmdbId: meta?.tmdb_id,
    tmdbTitle: meta?.title,
    merged: mergedSources,
  })

  // Every site's listing is looked up as soon as the title opens, not on demand:
  // the sources panel is always on screen, and its whole job is to show what the
  // other sites have before you go looking.
  //
  // `season` is a dependency and not an afterthought: it is 0 until the page
  // loads, and candidates are matched on it, so a lookup fired before then finds
  // nothing and — being remembered as done — never retries. That is what left
  // every season past the first showing its own site alone.
  // A video (YouTube, Twitch, a pasted link) is on no other site: no lookup to spend.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (named) loadSiteSources() }, [seriesName, sourceId, sourceUrl, season, detail, named, meta?.tmdb_id])
  // The copy on disk is not a site, and it already has its own row in the
  // sources panel. It reaches this list because a title opened from the
  // downloaded library *is* the open source, and the open source is always
  // listed — so it would otherwise appear twice. Dropping it here also spares
  // a season fetch for a listing nothing would render.
  const siteListings = useMemo(
    () => siteSources.filter(s => s.source !== DOWNLOADED_SOURCE),
    [siteSources],
  )
  const listings = useSourceListings(siteListings, activeLang)

  // The open site could not serve the title at all (senpai's ad gate, a dead
  // mirror) and nothing it came with could either: move to the best-ranked
  // other site whose listing loaded, rather than stop on an error.
  const fallbackIds = error && !detail
    ? listings.filter(l => !l.current && !l.failed && Object.keys(l.embeds).length).map(l => l.source)
    : []
  const fallbackTo = orderProviders(fallbackIds, settings.preferred_sites)[0]
  useEffect(() => {
    const next = listings.find(l => l.source === fallbackTo && !l.current)
    if (next) switchListing(next)
    // Once per site found: `listings` changes identity on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallbackTo])

  // Languages belong to the title, not to the site you happen to be on: senpai
  // carries VF only for most anime, so a VOSTFR that exists elsewhere would stay
  // invisible until you switched sites by hand. Every listing's answer is folded
  // in here, and picking one of those languages moves to the site that has it.
  const allLangs = useMemo(
    () => [...new Set([...langs, ...listings.flatMap(l => l.langs)])],
    [langs, listings],
  )
  const [allEpLangs, allEpTitles] = useMemo(() => {
    const map: Record<number, string[]> = {}
    const titles: Record<number, string> = { ...epTitles }
    const add = (number: number, codes: string[]) => {
      const seen = (map[number] ??= [])
      for (const code of codes) if (!seen.includes(code)) seen.push(code)
    }
    for (const [number, codes] of Object.entries(epLangs)) add(Number(number), codes)
    for (const listing of listings) {
      for (const [number, codes] of Object.entries(listing.epLangs)) {
        add(Number(number), codes)
      }
      for (const [number, title] of Object.entries(listing.epTitles)) {
        titles[Number(number)] ??= title
      }
    }
    // Switcher order first, so the chips read the same on every row.
    for (const codes of Object.values(map)) {
      codes.sort((a, b) => allLangs.indexOf(a) - allLangs.indexOf(b))
    }
    return [map, titles] as const
  }, [epLangs, epTitles, listings, allLangs])

  // The show's other seasons, for the playlist's season tree.
  // A video has no seasons: never look its title up on the streaming sites,
  // even before (or without) its page loading.
  const showSeasons = useShowSeasons(
    seriesName, sourceId, sourceUrl, !!detail?.is_film || isVideo || isFolder, season,
  )

  /** Move to another site's listing from the sources panel, optionally in a
   *  given language. The open episode travels; a listing that lacks that exact
   *  number falls back to the nearest one on load. */
  function switchListing(
    next: SourceListing, nextLang?: string, episodeNumber?: number,
  ) {
    // Carry the alternates across, and fold in the listing being left so it is
    // reachable from the other side. Without this the route arrives with no
    // `alt`, the panel rebuilds from the new page alone, and every other site
    // vanishes until an async re-lookup happens to find it again — switching to
    // one site looked like it deleted the others.
    const carried = [
      ...(altPageUrls ?? []).map((url, i) => ({
        url,
        src: (altSources ?? [])[i] || 'fstream',
      })),
      { url: sourceUrl, src: sourceId },
    ]
    const kept: { url: string; src: string }[] = []
    const seen = new Set<string>([listingKey(next.source, next.page_url)])
    for (const alt of carried) {
      const key = listingKey(alt.src, alt.url)
      if (!alt.url || seen.has(key)) continue
      seen.add(key)
      kept.push(alt)
    }

    // Another site is another view (keyed on the site), which starts closed.
    if (sourcesOpen && next.source !== sourceId) sessionStorage.setItem(SOURCES_OPEN_KEY, '1')
    // Through the season switch's path, so playback moves to the new site
    // instead of staying on the old one while the new one is only browsed.
    onSwitchSeason({
      u: next.page_url,
      t: seriesName,
      p: posterUrl,
      lang: nextLang ?? activeLang,
      ep: (episodeNumber ?? currentNumber) || undefined,
      src: next.source,
      alt: kept.length ? kept.map(a => a.url).join('|') : undefined,
      altsrc: kept.length ? kept.map(a => a.src).join('|') : undefined,
    })
  }

  /** The listing that can play an episode in a language, the open one first.
   *
   *  Falls back to the listing's own languages for a site that cannot answer
   *  per episode, and for films, which have no episode to ask about. */
  function listingWith(wanted: string, number: number | null): SourceListing | undefined {
    const has = (l: SourceListing) =>
      (number !== null && l.epLangs[number] ? l.epLangs[number] : l.langs).includes(wanted)
    return listings.find(l => l.current && has(l)) ?? listings.find(has)
  }

  /** Switch language, moving to whichever site actually has it. */
  function selectLang(next: string) {
    if (next === activeLang) return
    const target = listingWith(next, currentNumber)
    if (target && !target.current) {
      switchListing(target, next, currentNumber ?? undefined)
      return
    }
    setActiveLang(next)
  }

  /** Open another season of this show, keeping the title identity so the
   *  watch-state key and the poster survive the move. No episode travels: a
   *  different season's numbering means nothing here, so it opens at its own
   *  first playable episode. */
  function switchSeason(next: ShowSeason, ep?: EpisodeDetail) {
    const others = otherPages(next.source, next.page_url)
    onSwitchSeason({
      u: next.page_url,
      t: seriesName,
      p: posterUrl,
      lang: activeLang,
      src: next.source,
      alt: others.map(p => p.page_url).join('|') || undefined,
      altsrc: others.map(p => p.source).join('|') || undefined,
      ep: ep?.number,
    })
  }

  // The other seasons' episodes, loaded when the playlist opens one.
  const { lists: seasonLists, load: loadSeason } = useSeasonLists(showSeasons, activeLang, !!detail)
  // The rate of the AI frames in the file an episode plays from: those with some
  // are misted in both lists (docs/SPEC-improved-downloads.md, D8).
  const aiRates = useMemo(() => {
    const rates = new Map<string, number>()
    for (const n of new Set([season, ...showSeasons.map(s => s.season_number)])) {
      const title = titleFor(downloadedTitles, seriesName, n)
      for (const f of title?.files ?? []) {
        if (!f.ai_fps) continue
        const plays = fileFor([title!], seriesName, n, f.number, activeLang)
        if (plays?.ai_fps) rates.set(`${n}:${f.number}`, plays.ai_fps)
      }
    }
    return rates
  }, [downloadedTitles, seriesName, season, showSeasons, activeLang])
  const aiOf = useCallback((s: number, e: number) => aiRates.get(`${s}:${e}`) ?? 0, [aiRates])

  // Each episode's file on disk, for its picture in the list: the one that plays
  // here, else any other language's.
  const diskFiles = useMemo(() => {
    const files = new Map<string, DownloadedFile>()
    for (const n of new Set([season, ...showSeasons.map(s => s.season_number)])) {
      const title = titleFor(downloadedTitles, seriesName, n)
      for (const f of title?.files ?? []) {
        const key = `${n}:${f.number}`
        if (!files.has(key)) files.set(key, fileFor([title!], seriesName, n, f.number, activeLang) ?? f)
      }
    }
    return files
  }, [downloadedTitles, seriesName, season, showSeasons, activeLang])
  const fileOf = useCallback(
    (s: number, e: EpisodeDetail) => (e.path ? { path: mediaKey(e.storage ?? 'local', e.path) } : diskFiles.get(`${s}:${e.number}`)),
    [diskFiles],
  )

  // Language first: when the open episode has nothing to play in the chosen
  // language but another site carries it, move there rather than silently
  // falling back to a language nobody asked for. Each (episode, language) is
  // tried once, so a site that turns out not to have it either cannot start a
  // ping-pong between listings.
  const autoSwitched = useRef('')
  useEffect(() => {
    if (!detail || currentNumber === null) return
    const here = detail.episodes.find(e => e.number === currentNumber)
    // A copy on disk is a source, so don't go hunting other sites for it.
    if (here && playableHere(here)) return
    const attempt = `${sourceUrl}|${currentNumber}|${activeLang}`
    if (autoSwitched.current === attempt) return
    const rescue = listings.find(
      l => !l.current && (l.epLangs[currentNumber] ?? []).includes(activeLang),
    )
    if (!rescue) return
    autoSwitched.current = attempt
    switchListing(rescue)
    // switchListing closes over what the deps already cover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, currentNumber, activeLang, listings, sourceUrl])

  /** Attach title identity so playback/casting can record watch-state.
   *
   *  Memoised together with `playlist` below: VideoPane keys its per-episode
   *  state (resume point, auto-next countdown) on the episode object, so a
   *  fresh object on every render would wipe that state whenever anything
   *  re-renders this view. */
  const toPlayable = useCallback((e: EpisodeDetail, d: SeasonDetail): PlayableEpisode => {
    // A copy on a private storage keeps its progress in the private store.
    const copy = isFolder
      ? (e.path ? { storage: e.storage ?? 'local' } : undefined)
      : downloadedTitle
        && fileFor([downloadedTitle], seriesName, d.is_film ? 0 : d.season, e.number, activeLang)
    const isPrivate = !!copy && storages.some(s => s.private && s.id === (copy.storage ?? 'local'))
    return {
      number: e.number,
      title: e.title,
      embed_urls: e.embed_urls,
      series_name: seriesName,
      season: d.is_film ? 0 : d.season,
      poster_url: posterUrl,
      page_url: sourceUrl,
      lang: activeLang,
      source: sourceId,
      // The highest number rather than the count, so a sparse playlist can't
      // make the library think the season has ended early.
      seasonEpisodes: d.episodes.length
        ? Math.max(...d.episodes.map(x => x.number))
        : undefined,
      ...(isPrivate && { private: true }),
      file_key: ownKey(e, sourceId, d.is_film),
      ...(isFolder && e.path && {
        disk_path: mediaKey(e.storage ?? 'local', e.path),
      }),
    }
  }, [seriesName, posterUrl, sourceUrl, activeLang, sourceId, downloadedTitle, storages, isFolder])

  /** A folder season's file, as the rest of the view knows a file on disk. */
  const folderFile = (ep: PlayableEpisode) => {
    const e = detail?.episodes.find(x => x.number === ep.number)
    return browseFile(e?.storage ?? 'local', { name: ep.title, size: 0, mtime: 0, path: e?.path ?? '' })
  }

  const playlist: PlayableEpisode[] = useMemo(
    () => (detail
      ? detail.episodes.filter(playableHere).map(e => toPlayable(e, detail))
      : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detail, toPlayable, downloadedTitle, activeLang],
  )
  const index = Math.max(0, playlist.findIndex(e => e.number === currentNumber))
  const current: PlayableEpisode | undefined = playlist[index]
  // Another episode starts at its own place: a cast sent before it plays must
  // not go on from where the one before was.
  const currentKey = current && episodeKey(current)
  const [positionOf, setPositionOf] = useState(currentKey)
  if (positionOf !== currentKey) { setPositionOf(currentKey); setPosition(0) }
  // Shuffle: an order drawn when the season opens or shuffle turns on, kept in
  // memory (docs/SPEC-browse-only.md). Unwatched first; Next follows it.
  const shuffleOn = shuffle && playlist.length > 1
  const watchRef = useRef(watch)
  watchRef.current = watch
  const indexRef = useRef(index)
  indexRef.current = index
  // Keyed on the episode numbers: playlist's identity changes when the library
  // refreshes (window focus), which must not reshuffle mid-session.
  const playlistSig = `${seriesName}|${season}|${playlist.map(e => e.number).join(',')}`
  const order = useMemo(
    () => (shuffleOn
      ? shuffleOrder(playlist.length, i => !!watchRef.current[episodeKey(playlist[i])]?.watched, indexRef.current)
      : null),
    // Drawn on a new season or a toggle, not on every episode change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shuffleOn, playlistSig],
  )
  const nextAt = order ? nextInOrder(order, index) : index + 1 < playlist.length ? index + 1 : null
  const nextEp = nextAt === null ? undefined : playlist[nextAt]
  // What the TV plays: the rest of the order, the current episode first.
  const castFrom = order && order.includes(index) ? order.slice(order.indexOf(index)).map(i => playlist[i]) : null
  // Stable: VideoPane's countdown timer restarts whenever this identity changes.
  const nextNumber = nextEp?.number
  const advance = useCallback(
    () => { if (nextNumber !== undefined) setCurrentNumber(nextNumber) },
    [nextNumber],
  )
  // A video's Up next opens that video's page (stable for the same reason).
  const nextVideo = isVideo && !isPage && upNext.autoplay ? upNext.next : null
  const nextVideoRef = useRef(nextVideo)
  nextVideoRef.current = nextVideo
  const nextVideoUrl = nextVideo?.page_url
  const advanceVideo = useCallback(
    () => { if (nextVideoRef.current) playVideoRef.current(nextVideoRef.current) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nextVideoUrl],
  )

  // The downloaded copy of the episode on screen, when there is one. Memoised
  // on the path: the hook reads a new source object as a new episode, so a
  // fresh identity every render would restart playback.
  // Disk first: a file in this language, else one whose language is not known,
  // plays before any stream (a host is one tap away in the switch).
  const epDiskFile = current
    ? current.disk_path
      ? folderFile(current)
      : fileFor(downloadedTitles, seriesName, season, current.number, activeLang, version)
    : undefined
  const versions = epDiskFile && !isFolder ? versionsOf(downloadedTitle, epDiskFile) : []
  const downloadedFile = playing ? epDiskFile : undefined
  const downloadedPath = downloadedFile?.path
  // Captions for the copy on disk. A stored file's subtitles are either muxed
  // into it or sitting beside it as `.vtt`, and neither reaches a `<video>` by
  // itself — the server lists both and serves them as WebVTT, which is the one
  // thing a `<track>` element can load. Keyed on the path, so switching episode
  // drops the previous episode's cues instead of showing them over the new one.
  // Stored with the path they belong to, so a stale answer for the previous
  // episode is never read as this one's — and so the reset on switching happens
  // during render rather than in the effect, which would cost an extra pass.
  const [subs, setSubs] = useState<{
    path?: string; list: StreamSubtitle[]; audio: DownloadedTrack[]; hls?: boolean
  }>({ list: NO_SUBTITLES, audio: NO_AUDIO })
  useEffect(() => {
    if (!downloadedPath) return
    let live = true
    downloadedTracks(downloadedPath).then(tracks => {
      if (!live) return
      setSubs({
        path: downloadedPath,
        audio: tracks.audio,
        hls: tracks.hls,
        list: tracks.subtitles
          // A picture-based track has no text to show; it is reported so the
          // reason is knowable, and skipped so the menu holds nothing dead.
          .filter(t => t.text && t.url)
          .map(t => ({
            proxy_url: t.url as string,
            lang: t.lang,
            label: t.label,
            default: t.default,
          })),
      })
    })
    return () => { live = false }
  }, [downloadedPath])
  const fresh = subs.path === downloadedPath
  const downloadedSubs = fresh ? subs.list : NO_SUBTITLES
  const downloadedAudio = fresh ? subs.audio : NO_AUDIO

  // Which audio track to play; 0 (the file's own first) until asked otherwise.
  // Reset per file, because track 2 of one episode has nothing to do with track
  // 2 of the next — and a stale index would silently play the wrong language.
  const [audioIndex, setAudioIndex] = useState(0)
  const [audioFor, setAudioFor] = useState(downloadedPath)
  if (audioFor !== downloadedPath) { setAudioFor(downloadedPath); setAudioIndex(0) }
  // Guards against an index left over from a file that had more tracks.
  const audioTrack = audioIndex < downloadedAudio.length ? audioIndex : 0

  const slowedCopy = !!downloadedFile && isSlowed(downloadedFile)
  const downloadedSource = useMemo(
    // Held until the tracks are known, so the audio track to play is. The
    // server says how each screen plays the file (see `mediaPlan`).
    () => (downloadedPath && fresh
      ? {
        // Track 0 is left out: the file as it is, not a copy built around it.
        url: downloadedFileUrl(downloadedPath, audioTrack || undefined),
        kind: 'mp4' as const,
        provider: DOWNLOADED_PROVIDER,
        subtitles: downloadedSubs,
        audioLangs: downloadedAudio.map(t => t.lang),
        // The tracks answer read the file and its length: it can be played,
        // as it is or re-encoded, so the player starts now rather than after a check.
        ready: subs.hls,
        slowed: slowedCopy,
      }
      : null),
    [downloadedPath, fresh, audioTrack, downloadedSubs, downloadedAudio, subs.hls, slowedCopy],
  )

  // The other sites' hosts for this episode, tried along with this one's.
  // Keyed on what they are: `listings` is a new array on every render.
  const rivalKey = JSON.stringify(playing && current
    ? rivalsOf(listings, current.number, activeLang, seriesName, current.embed_urls) : [])
  const rivals = useMemo<Entrant[]>(() => JSON.parse(rivalKey), [rivalKey])
  const { providers, status, sources, active, select, markFailed, retry, probing, failure, lost } =
    useProviderSources(
      playing ? (current?.embed_urls ?? NO_EMBEDS) : NO_EMBEDS,
      sourceId,
      // The download ranking decides playback too — one preference, not two.
      playbackOrder(settings.preferred_hosts, detail?.provider_order),
      downloadedSource,
      rivals,
      playing && (siteSourcesLoading || listings.some(l => !l.current && l.loading)),
      // A phone held upright still plays its films on its short side.
      useBrowserQuality() || Math.round(Math.min(screen.width, screen.height) * devicePixelRatio),
    )
  const source = active ? sources[active] : null
  const rivalOf = (id: string | null) => rivals.find(e => e.id === id)
  const nameOf = (id: string) => {
    const e = rivalOf(id)
    return e ? `${e.provider} on ${e.site}` : id
  }
  // A host stopped while playing: the next one that answered takes over after a
  // countdown the viewer can cancel (then nothing plays until they pick one).
  const nextHost = lost
    ? [...providers, ...rivals.map(e => e.id)].find(p => p !== lost && p !== DOWNLOADED_PROVIDER && sources[p] && status[p] !== 'failed') ?? null
    : null
  const [cancelledFor, setCancelledFor] = useState<string | null>(null)
  const lostName = lost === DOWNLOADED_PROVIDER ? 'The file on disk' : lost && nameOf(lost)
  const stalled = playing && !source && !!lost && !!nextHost
  const counting = stalled && cancelledFor !== lost
  useEffect(() => {
    if (!counting || !nextHost) return
    const t = window.setTimeout(() => select(nextHost), 2400)
    return () => clearTimeout(t)
    // `select` is new each render; the countdown restarts only for another host.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counting, nextHost])
  const sourceFailed = playing && !probing && !source && !stalled
  // The copy on disk is being read (tracks, then the decode check). On a drive
  // that spun down this takes many seconds, which a bare spinner reads as a hang.
  const openingNotice = downloadedPath && (!fresh || status[DOWNLOADED_PROVIDER] === 'loading')
    ? 'Waking the disk and starting the transcode — a sleeping drive can take up to 30 s…'
    : null

  function setCurrent(ep: EpisodeDetail) {
    setCurrentNumber(ep.number)
  }

  /** Play an episode in another language. The season refetches, so the wanted
   *  episode is remembered and picked up when the new detail lands. */
  function selectEpisodeLang(ep: EpisodeDetail, next: string) {
    if (next === activeLang && playableHere(ep)) { setCurrent(ep); return }
    // Already on disk in the language asked for — play it, don't go looking.
    if (playableIn(ep.number, ep.embed_urls, next)) { setCurrent(ep); setActiveLang(next); return }
    const target = listingWith(next, ep.number)
    if (target && !target.current) {
      switchListing(target, next, ep.number)
      return
    }
    setPendingNumber(ep.number)
    setActiveLang(next)
  }

  /** Flip an episode's watched flag from the playlist. */
  function toggleWatched(ep: EpisodeDetail) {
    if (!detail) return
    setWatched(toPlayable(ep, detail), !watchedNumbers.has(ep.number))
  }

  /** The file an improved one would be made from, when there is one on disk. */
  const originalOf = (e: EpisodeDetail, n = season) => (isFolder
    ? e.path && mediaKey(e.storage ?? 'local', e.path)
    : originalFor(downloadedTitles, seriesName, n, e.number, activeLang)?.path) || undefined

  /** What to ask the server for, for an episode of the season at *page*; null
   *  when there is nothing of it in this language. */
  const downloadOf = (ep: EpisodeDetail, n: number, page: { page_url: string; source: string }): DownloadItem | null => {
    // Where an episode of the season on screen is taken from: the highest-ranked
    // site that carries it in this language, else the listing on screen. Ranking a
    // site therefore downloads from it without having to open it first.
    const ranked = n === season
      ? (settings.preferred_sites ?? []).map(id => listings.find(l => l.source === id && l.embeds[ep.number])).find(Boolean)
      : undefined
    const embeds = ranked?.embeds[ep.number] ?? ep.embed_urls
    const original = originalOf(ep, n)
    if (!Object.keys(embeds).length && !original) return null
    return {
      ...pickHost(embeds, settings.preferred_hosts),
      all_providers: embeds,
      episode_name: (!Object.keys(embeds).length && original?.split('/').pop())
        || (detail?.is_film ? sanitizeName(seriesName) + '.mp4' : ep.filename),
      original,
      series_name: seriesName,
      season: n,
      lang: activeLang,
      source: ranked?.source ?? page.source,
      // Kept next to the file so the local library can show a poster and
      // reopen the title; the path itself records neither.
      poster_url: posterUrl,
      page_url: ranked?.page_url ?? page.page_url,
    }
  }

  /** The title's seasons, to pick downloads from. Called by the panel, so only while it is open. */
  const downloadSeasons = (): TrackSeason[] => {
    if (!detail) return []
    const here: ShowSeason = { season_number: season, page_url: sourceUrl, source: sourceId, current: true }
    return (showSeasons.length ? showSeasons : [here]).map(s => {
      const n = s.season_number
      const list = n === season ? { status: 'ok' as const, episodes: detail.episodes } : seasonLists[n] ?? { status: 'loading' as const }
      const disk = titleFor(downloadedTitles, seriesName, n)
      return {
        season: n,
        name: isFolder || isPage ? 'Videos' : `Season ${n}`,
        short: isFolder || isPage ? 'All' : `S${n}`,
        status: list.status,
        episodes: list.status !== 'ok' ? [] : list.episodes.map(e => ({
          key: keyOf(n, e.number), number: e.number, title: e.title, item: downloadOf(e, n, s),
          onDisk: isFolder || langsFor(disk, e.number, activeLang).includes(activeLang),
        })),
      }
    })
  }

  // What the panel offers to improve is judged on the video on screen: its original,
  // and what the player it is on is set to.
  const setTo = {
    browser: { fps: useBrowserFps(), quality: useBrowserQuality() },
    tv: { fps: useTvFps(), quality: useTvQuality() || undefined },
  }
  const onTv = useCastSession() !== null
  // Kept while its mark on the Playback button slides shut.
  const speed = useBrowserSpeed()
  const [slowedTo, setSlowedTo] = useState(speed)
  if (speed !== 1 && speed !== slowedTo) setSlowedTo(speed)
  const openEpisode = detail?.episodes.find(e => e.number === currentNumber)
  const openOriginal = downloadedPath && openEpisode && originalOf(openEpisode)
  const improvable = {
    url: openOriginal ? downloadedFileUrl(openOriginal) : source?.url,
    ...(onTv ? setTo.tv : setTo.browser),
    seconds: (getBrowserSession()?.duration ?? 0) * (slowedCopy ? epDiskFile?.speed ?? 1 : 1) || (openEpisode && watch[ownKeyOf(openEpisode)]?.duration) || videoLink?.duration || 0,
    secondsOf: (item: DownloadItem) => {
      const e = detail?.episodes.find(x => detail.is_film || (item.original ? originalOf(x) === item.original : x.filename === item.episode_name))
      return (e && watch[ownKeyOf(e)]?.duration) || 0
    },
  }

  /** The watch key of a listed episode: its own, else series/season/number. */
  function ownKeyOf(e: EpisodeDetail): string {
    return ownKey(e, sourceId, !!detail?.is_film) ?? watchKey(seriesName, season, e.number)
  }
  const watchKeyOf = (s: number, n: number) => {
    const e = isFolder || isPage ? detail?.episodes.find(x => x.number === n) : undefined
    return e ? ownKeyOf(e) : watchKey(seriesName, s, n)
  }
  const watchedNumbers = new Set(
    (detail?.episodes ?? [])
      .filter(e => watch[ownKeyOf(e)]?.watched)
      .map(e => e.number),
  )
  const progress: Record<number, number> = {}
  for (const e of detail?.episodes ?? []) {
    const w = watch[ownKeyOf(e)]
    if (w && w.duration > 0) progress[e.number] = w.position / w.duration
  }

  /** Watched flag and part-watched progress of any season's episode. */
  const watchOf = (s: number, n: number) => {
    const w = watch[watchKeyOf(s, n)]
    return { watched: !!w?.watched, progress: w && w.duration > 0 ? w.position / w.duration : undefined }
  }

  const downloadedLangs = useMemo(() => {
    const out: Record<number, string[]> = {}
    for (const e of detail?.episodes ?? []) {
      // A folder's files are all on disk, whatever language the viewer asks for.
      const langs = isFolder ? [activeLang] : langsFor(downloadedTitle, e.number, activeLang)
      if (langs.length) out[e.number] = langs
    }
    return out
  }, [downloadedTitle, detail, activeLang, isFolder])

  // The copy on disk, described for the sources panel. Languages are the ones
  // *this episode* is stored in, so a season you only partly downloaded shows
  // the row struck through on the episodes you never fetched.
  const episodeFiles = downloadedTitle && currentNumber !== null
    ? downloadedTitle.files.filter(f => downloadedTitle.is_film || f.number === currentNumber)
    : []
  const downloadedActive = active === DOWNLOADED_PROVIDER

  // The language toggle: VF or VOST, each the title's first language in it.
  const rank = (l: string) => (LANG_ORDER.includes(l) ? LANG_ORDER.indexOf(l) : LANG_ORDER.length)
  const titleLangs = allLangs.filter(l => l !== UNKNOWN_LANG).sort((a, b) => rank(a) - rank(b))
  // A pasted link has no versions to choose from.
  const langCats = sourceId === WEB_SOURCE ? [] : LANG_CATS.map(c => ({ id: c.id, label: c.label, available: titleLangs.some(l => c.codes.includes(l)) }))
  const pickCat = (id: string) => {
    const c = LANG_CATS.find(x => x.id === id)
    if (!c || c.codes.includes(activeLang)) return
    const target = titleLangs.find(l => c.codes.includes(l))
    if (target) selectLang(target)
  }

  /** Play the copy on disk, switching language first when asked for another.
   *  A language switch refetches the season; the downloaded copy leads the
   *  provider order, so it is picked up again on the other side. */
  const playDownloaded = (nextLang?: string) => {
    if (nextLang && nextLang !== activeLang) { setActiveLang(nextLang); return }
    select(DOWNLOADED_PROVIDER)
  }

  // Languages the title has somewhere that no site (nor the disk) has for this
  // episode: listed under the sources, once every site has answered.
  const missingLangs = siteSourcesLoading || currentNumber === null ? [] : allLangs.filter(l =>
    !keptLangs.includes(`${currentNumber}:${l}`)
    && !episodeFiles.some(f => f.lang === l || (f.lang === UNKNOWN_LANG && l === activeLang))
    && !listings.some(li => !li.loading && !li.failed && (li.epLangs[currentNumber] || li.langs).includes(l)))
  // Where a missing language does exist: other episodes of this season, else the
  // sites that list it for the title.
  const missingWhere = Object.fromEntries(missingLangs.map(l => {
    const eps = Object.entries(allEpLangs).filter(([, codes]) => codes.includes(l)).map(([n]) => Number(n)).sort((a, b) => a - b)
    const label = (n: number) => `E${String(n).padStart(2, '0')}`
    const sites = listings.filter(li => li.langs.includes(l)).map(li => li.label)
    return [l, eps.length
      ? `In this season: ${eps.slice(0, 4).map(label).join(', ')}${eps.length > 4 ? ` and ${eps.length - 4} more` : ''}`
      : sites.length ? `${sites.join(', ')} ${sites.length > 1 ? 'list' : 'lists'} ${l.toUpperCase()} for other episodes` : null]
  }))

  const sourcesFor = (picked?: () => void) => (
    <>
    <SourcesPanel
      listings={listings}
      episodeNumber={currentNumber}
      lang={activeLang}
      cats={langCats}
      cat={catOf(activeLang)?.id ?? null}
      onCat={pickCat}
      seriesName={seriesName}
      loading={siteSourcesLoading}
      // The file is its own row now, so it is not also offered as a host.
      currentHosts={providers.filter(p => p !== DOWNLOADED_PROVIDER)}
      hostStatus={status}
      activeHost={active}
      failed={sourceFailed}
      failure={failure}
      lost={stalled ? lostName : null}
      next={counting && nextHost ? nameOf(nextHost) : null}
      lostHost={stalled ? lost : null}
      onCancelNext={() => setCancelledFor(lost)}
      onSelectHost={host => { select(host); picked?.() }}
      onSelectSource={listing => { switchListing(listing); picked?.() }}
      onRetryHosts={retry}
      downloadedActive={downloadedActive}
    />
    <MissingVersions
      langs={missingLangs}
      episode={detail?.is_film ? null : `S${season} · E${String(currentNumber).padStart(2, '0')}`}
      activeLang={activeLang}
      where={missingWhere}
      watch={isVideo || isFolder ? null : { pageUrl: sourceUrl, source: sourceId, seriesName, posterUrl, isFilm: !!detail?.is_film }}
      onKeep={lang => setKeptLangs(k => [...k, `${currentNumber}:${lang}`])}
    />
    </>
  )
  const sourceControl = sourcesFor()

  // Desktop only: keeps the playlist open as a column (lit), or folds it back into
  // the rail. A click on the list header's empty space does the same.
  const pin = (
    <button
      type="button"
      data-pin
      onClick={togglePlaylistCollapsed}
      aria-pressed={!collapsed}
      aria-label={collapsed ? 'Keep the playlist open' : 'Fold the playlist into the rail'}
      title={collapsed ? 'Keep open' : 'Fold into the rail'}
      className={`grid place-items-center w-8 h-8 rounded-[10px] transition-[scale,background-color,color] duration-100 active:scale-92 ${
        collapsed ? 'bg-white/6 text-base-content/85' : 'bg-primary/22 text-primary'
      }`}
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" />
      </svg>
    </button>
  )

  // Choosing an episode: while browsing it is the request to start playing it.
  const selectEpisode = (ep: EpisodeDetail) => {
    if (!fine) setPeek(false)
    setCurrent(ep)
    if (!playing) requestPlayback(ep.number)
  }

  /** The playlist; the desktop copy carries the pin. */
  const nextLabel = nextEp ? `S${season} · E${String(nextEp.number).padStart(2, '0')}` : null
  const playNext = () => {
    const next = detail?.episodes.find(e => e.number === nextEp?.number)
    if (next) selectEpisode(next)
  }
  const renderList = (desktop: boolean) => detail && (
    <EpisodeList
      aiOf={aiOf}
      fileOf={fileOf}
      tmdbId={meta?.kind === 'tv' ? meta.tmdb_id : undefined}
      art={(meta?.backdrop_url || meta?.poster_url || posterUrl).replace('/w1280/', '/w780/')}
      idle={desktop && collapsed && !peek}
      filmLabel={isVideo ? 'Video' : undefined}
      episodes={detail.episodes}
      currentNumber={currentNumber}
      watchedNumbers={watchedNumbers}
      progress={progress}
      langs={isPage ? [] : allLangs}
      activeLang={activeLang}
      epLangs={allEpLangs}
      epTitles={allEpTitles}
      downloadedLangs={downloadedLangs}
      isFilm={detail.is_film}
      season={season}
      seasons={showSeasons}
      seasonLists={seasonLists}
      onLoadSeason={loadSeason}
      onPlayOther={switchSeason}
      watchOf={watchOf}
      onSelect={selectEpisode}
      onLang={selectLang}
      onToggleWatched={toggleWatched}
      onSelectEpisodeLang={selectEpisodeLang}
      headerAction={desktop ? pin : undefined}
      onHeaderClick={desktop ? togglePlaylistCollapsed : undefined}
      nextLabel={nextLabel}
      onNext={playNext}
      shuffle={shuffleOn}
      nextNumber={nextNumber}
      onShuffle={setShuffle}
      autoplay={autoplay}
      onAutoplay={setAutoplay}
    />
  )

  const closeDownload = useCallback(() => setDownloadOpen(false), [])
  const downloadShown = downloadOpen && visible && !!detail?.episodes.length
  // While this title downloads the button says how far, wherever the panel is.
  const downloading = run?.active.length ? run : null
  const downloadButton = (className = '') => (
    <button
      type="button"
      ref={downloadAnchor}
      onClick={() => setDownloadOpen(!downloadOpen)}
      disabled={loading || !detail?.episodes.some(e => playableHere(e) || originalOf(e))}
      aria-haspopup="dialog"
      aria-expanded={downloadShown}
      aria-label={downloading ? `Download, ${downloading.done} of ${downloading.total} done` : 'Download'}
      title="Download"
      className={`relative btn btn-sm gap-1.5 max-lg:h-11 max-lg:min-w-11 max-lg:px-2.5 ${downloadShown ? 'ring-2 ring-primary/70' : ''} ${className}`}
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
        <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
      </svg>
      {downloading
        ? (
          <span className="tabular-nums">
            {downloading.total === 1 ? `${Math.floor(downloading.progress * 100)}%`
              : <>{downloading.done}<span className="max-lg:hidden"> of </span><span className="lg:hidden">/</span>{downloading.total}</>}
          </span>
        )
        : <span className="max-lg:hidden">Download</span>}
      {downloading && (
        <span aria-hidden="true" className="absolute inset-x-2 bottom-1 h-0.5 overflow-hidden rounded-full bg-white/15">
          <span className="block h-full origin-left bg-primary transition-transform duration-1000 ease-linear motion-reduce:transition-none" style={{ transform: `scaleX(${downloading.progress})` }} />
        </span>
      )}
    </button>
  )

  const downloadPanel = (
    <DownloadPanel
      wide={wide}
      onClose={closeDownload}
      seasonsNow={downloadSeasons}
      playing={{ season, number: currentNumber }}
      single={isSingle ? shownName : undefined}
      noun={isFolder || isPage ? 'video' : 'episode'}
      lang={isFolder || sourceId === WEB_SOURCE ? '' : activeLang.toUpperCase()}
      pick={downloadPick}
      onPick={setDownloadPick}
      onRetrySeason={n => void loadSeason(n, true)}
      destination={settings.download_destination}
      onScreen={improvable}
      live={videoLink?.is_live}
      order={{
        siteOptions: listings.map(l => ({ id: l.source, label: l.label })),
        preferredSites: settings.preferred_sites,
        preferredHosts: settings.preferred_hosts,
        hostOptions: settings.known_hosts,
        defaultHosts: settings.default_hosts,
        defaultSites: settings.default_sites,
        onPreferences: patch => void onUpdateSettings(patch),
      }}
      jobs={jobs}
      run={run}
      onStarted={onJobsCreated}
      onStop={ids => ids.forEach(onCancelJob)}
    />
  )

  // A title opened from disk with nothing beside it: say which file is playing.
  const diskFile = isSingle && !side && sourceId === DOWNLOADED_SOURCE && currentNumber !== null
    ? fileFor(downloadedTitles, seriesName, season, currentNumber, activeLang, version)
    : undefined

  // Below desktop the player docks instead of staying whole: it scrolls with
  // the page until only its bottom third (seek bar, time, fullscreen) is left
  // under the top bar, and the part leaving the screen dims as it goes. Both
  // follow the measured player, so the dock holds at any width and zoom.
  const playerBox = useRef<HTMLDivElement>(null)
  const [dock, setDock] = useState({ top: 0, progress: 0 })
  const hasEpisodes = Boolean(detail?.episodes.length)
  useEffect(() => {
    const wide = matchMedia('(min-width: 64rem)')
    // From md the sidebar layout's search bar (4rem) is what sits on top.
    const tablet = matchMedia('(min-width: 48rem)')
    let frame = 0
    const measure = () => {
      frame = 0
      const box = playerBox.current
      if (!box || wide.matches) {
        setDock(d => (d.top || d.progress ? { top: 0, progress: 0 } : d))
        return
      }
      const bar = tablet.matches ? 64 : 56
      const { top, height } = box.getBoundingClientRect()
      const travel = (height * 2) / 3
      const progress = travel ? Math.min(Math.max(bar - top, 0), travel) / travel : 0
      // 8px is the wrapper's top padding, which docks above the bar too.
      const next = { top: Math.round(bar - 8 - travel), progress }
      setDock(d => (d.top === next.top && Math.abs(d.progress - progress) < 0.01 ? d : next))
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    schedule()
    addEventListener('scroll', schedule, { passive: true })
    addEventListener('resize', schedule)
    wide.addEventListener('change', schedule)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('scroll', schedule)
      removeEventListener('resize', schedule)
      wide.removeEventListener('change', schedule)
    }
  }, [hasEpisodes])
  const docked = dock.progress > 0.98
  /** Where the page shows again under the player: its wrapper's bottom padding ends there. */
  const underPlayer = () => (playerBox.current?.getBoundingClientRect().bottom ?? 0) + 8
  const controls = useBrowserPlayerControls()
  const voices = useVoicesAsk(current, source)
  useEffect(() => { if (voices) wakeVoices(voices) }, [voices])
  const voicesNow = useVoicesState()

  const currentListing = listings.find(l => l.current)
  // A failure opens the sources by itself (the popover on desktop, the sheet on
  // a phone, both closing again once something plays), so a dead player is never
  // left without the way out on screen. Never over another page: the player goes on there.
  const sourcesShown = sourcesOpen && visible
  // Adjusted during render, as the audio track is above, rather than in an effect.
  const alarm = sourceFailed || counting
  const [failedSeen, setFailedSeen] = useState(false)
  if (alarm !== failedSeen) {
    setFailedSeen(alarm)
    setSourcesOpen(alarm)
  }
  // Hosts that failed on this episode, last one last: the banner names it while
  // the next is tried, and once none is left.
  const failedHosts = playing ? providers.filter(p => status[p] === 'failed') : []
  const site = downloadedActive ? 'On disk' : (rivalOf(active)?.site ?? currentListing?.label ?? sourceId)
  const activeHost = rivalOf(active)?.provider ?? active
  const retrying = playing && probing && failedHosts.length > 0 && active && status[active] !== 'failed'
    && played !== source?.url

  // The sources popover closes on Esc or a press outside the pill and popover.
  useEffect(() => {
    if (!sourcesOpen && !versionsOpen) return
    const close = () => { setSourcesOpen(false); setVersionsOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (![pillBox, sheetBox, versionsBox].some(box => box.current?.contains(t))) close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [sourcesOpen, versionsOpen])
  const closePlayback = useCallback(() => setPlaybackOpen(false), [])
  const episodeLabel = current && !detail?.is_film
    ? `E${String(current.number).padStart(2, '0')} · ${current.title}`
    : shownName

  // Document PiP, not the browser's element PiP: it carries the caption overlay
  // and controls into the floating window, which element PiP drops.
  // Chromium-only, so hidden elsewhere.
  const popOut = !pipWindow && isDocumentPiPSupported() && (
    <button
      className="btn btn-sm btn-ghost btn-square max-lg:size-11"
      onClick={() => { void openDocumentPiP() }}
      title="Pop out: play in a floating window that stays on top"
      aria-label="Pop out"
    >
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M19 11h-8v6h8v-6zm4 8V4.98A2 2 0 0 0 21 3H3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2zm-2 .02H3V4.97h18v14.05z" />
      </svg>
    </button>
  )

  const playbackShown = playbackOpen && visible && !!(playing && current)
  const playbackSheet = playbackShown && !wide
  const column = useRef<HTMLDivElement>(null)
  const playbackPanel = (
    <PlaybackPanel
      source={source}
      failed={sourceFailed}
      onChooseSource={() => {
        pillBox.current?.scrollIntoView({ block: 'center' })
        setSourcesOpen(true)
      }}
      onClose={closePlayback}
      voices={{
        ask: voices,
        state: voicesNow,
        // Only the copy on disk has several: a streamed host serves one. The
        // server builds the one chosen, as no browser can pick it, so its first
        // use pauses briefly.
        audio: active === DOWNLOADED_PROVIDER ? downloadedAudio.map(track => ({ label: track.label, on: track.index === audioTrack })) : NO_ROWS,
        // Without AI, the player's own menu has them.
        captions: (voicesNow?.subtitles && controls?.captions.map(c => ({ label: c.label, on: c.showing }))) || NO_ROWS,
        onAsk: next => { if (current) pickVoices(current, next) },
        onAudio: i => setAudioIndex(downloadedAudio[i].index),
        onCaption: i => controls?.showCaption(i),
      }}
    />
  )

  // Where the episode plays from: the copy on disk, or a stream. Disk comes
  // first; Online switches to the best host that answered, and once on it,
  // opens the sites and hosts in a card under the switch.
  const diskElse = !epDiskFile ? episodeFiles.find(f => f.lang && f.lang !== UNKNOWN_LANG) : undefined
  const diskBroken = playing && !!downloadedPath && status[DOWNLOADED_PROVIDER] === 'failed'
  const onDisk = playing
    ? downloadedActive || (!active && !lost && !!downloadedPath && !diskBroken)
    : !!epDiskFile
  const catLabel = (l: string) => catOf(l)?.label ?? l.toUpperCase()
  const diskSide = epDiskFile
    ? diskBroken
      ? { title: 'On disk', sub: "Couldn't open it", k: 'broken', err: true }
      : isFolder
        ? { title: 'On disk', sub: storages.find(s => s.id === (epDiskFile.storage ?? 'local'))?.label ?? 'This storage', k: epDiskFile.path }
        : { title: 'On disk', ai: Boolean(epDiskFile.ai_fps), sub: `${epDiskFile.ai_fps ? `${epDiskFile.ai_fps} fps · ` : ''}${isSlowed(epDiskFile) ? `${epDiskFile.speed}× · ` : ''}${fmtSize(epDiskFile.size)} · ${epDiskFile.lang === UNKNOWN_LANG ? 'language unknown' : catLabel(epDiskFile.lang)}`, k: epDiskFile.path }
    : diskElse
      ? { title: 'On disk', sub: `${catLabel(diskElse.lang)} only · ${fmtSize(diskElse.size)}`, k: diskElse.path }
      : { title: 'On disk', sub: 'Not downloaded', k: 'none' }
  const epLangsOf = (l: SourceListing) => (currentNumber !== null && l.epLangs[currentNumber]) || l.langs
  const streamSites = listings.filter(l => !l.loading && !l.failed && epLangsOf(l).includes(activeLang))
  const streamHosts = streamSites.reduce((n, l) => n + (l.current
    ? providers.filter(p => p !== DOWNLOADED_PROVIDER).length
    : currentNumber !== null ? (l.hosts[currentNumber]?.length ?? 0) : 0), 0)
  const stopped = stalled ? lostName : sourceFailed ? (active && active !== DOWNLOADED_PROVIDER ? activeHost : null) : null
  const onlineSub = stopped
    ? { sub: `${stopped} didn't play`, err: true }
    : sourceFailed
      ? { sub: 'Nothing played', err: true }
      : active && !downloadedActive
        ? { sub: active === sourceId ? site : `${activeHost} · ${site}` }
        : { sub: `${streamSites.length} ${streamSites.length === 1 ? 'site' : 'sites'} · ${streamHosts} ${streamHosts === 1 ? 'host' : 'hosts'}` }
  const onlineCat = sourceId === WEB_SOURCE ? undefined : catOf(activeLang)
  const pickDisk = () => {
    setSourcesOpen(false)
    if (onDisk && versions.length > 1) { setVersionsOpen(o => !o); return }
    if (!playing) { requestPlayback(currentNumber ?? undefined); return }
    playDownloaded(epDiskFile ? undefined : diskElse?.lang)
  }
  const pickVersion = (file: DownloadedFile) => {
    setVersionsOpen(false)
    setVersion(file)
    // The same tracks in the same order: the language playing goes on.
    if (playing) setAudioFor(file.path)
    else requestPlayback(currentNumber ?? undefined)
  }
  const pickOnline = () => {
    setVersionsOpen(false)
    if (playing && onDisk) {
      // The hosts are not tried while the copy on disk plays: the first is, then.
      const best = providers.find(p => p !== DOWNLOADED_PROVIDER && status[p] !== 'failed')
      if (best) { select(best); return }
    }
    setSourcesOpen(o => !o)
  }

  // The start of the line: the episode (or the title), then the switch. On a
  // phone each fills a row, so Download sits beside the title, playing or not:
  // before playing it would have a row to itself.
  const lineLead = (
    <div className="order-first basis-full lg:basis-auto lg:flex-1 min-w-0 flex flex-wrap lg:flex-nowrap items-center gap-x-3 gap-y-2.5">
      <h3 className="flex-1 lg:flex-initial min-w-0 truncate font-semibold tracking-tight text-base lg:text-lg">
        {episodeLabel}
      </h3>
      {!wide && downloadButton()}
      <div className="relative basis-full lg:basis-auto lg:flex-initial min-w-0 lg:min-w-min" ref={pillBox}>
        <WhereSwitch
          onDisk={onDisk}
          disk={diskSide}
          diskDisabled={(!epDiskFile && !diskElse) || diskBroken}
          online={{ title: onlineCat ? `Online · ${onlineCat.label}` : 'Online', k: onlineSub.sub, ...onlineSub }}
          expanded={sourcesShown}
          versionsExpanded={versions.length > 1 ? versionsOpen : undefined}
          onPickDisk={pickDisk}
          onPickOnline={pickOnline}
        />
        <DropCard
          open={sourcesShown}
          anchor={pillBox}
          cardRef={sheetBox}
          onClose={() => setSourcesOpen(false)}
          id="watch-sources"
          label="Sources"
        >
          {sourcesFor(() => setSourcesOpen(false))}
        </DropCard>
        <DropCard
          open={versionsOpen && visible && versions.length > 1}
          anchor={pillBox}
          cardRef={versionsBox}
          onClose={() => setVersionsOpen(false)}
          id="watch-versions"
          label="Versions on disk"
        >
          <Versions files={versions} current={epDiskFile?.path} playing={playing && onDisk} onPick={pickVersion} />
        </DropCard>
      </div>
    </div>
  )

  // Under the title: what it is, then its year, then (for a video) its channel.
  const statusLine = (
    <>
      {[
        detail && (isFolder
          ? `Folder · ${detail.episodes.length} ${detail.episodes.length === 1 ? 'video' : 'videos'}`
          : isPage
          ? `${linkHost(sourceUrl)} · ${detail.episodes.length} videos`
          : detail.is_film
          ? (isVideo ? 'Video' : 'Film')
          : showSeasons.length > 1 ? <em key="n">{showSeasons.length} seasons</em> : `Season ${detail.season}`),
        meta?.year,
      ].filter(Boolean).flatMap((part, i) => (i ? [' · ', part] : [part]))}
      {videoLink?.channel_url && (
        <>
          {' · '}
          <a href={channelHref(videoLink.channel_url, sourceId)} className="link link-hover text-base-content/70">
            {videoLink.channel}
          </a>
        </>
      )}
    </>
  )

  return (
    <div className="flex flex-col gap-4">
      {/* The player lives in a shared, persistent node so it survives navigation
          (mini-player, #20). It's driven from here even while minimised. */}
      {playerNode && (
      <InPortal node={playerNode}>
        {current && (
          <VideoPane
            ep={current}
            source={source}
            probing={probing}
            pending={openingNotice}
            failure={failure}
            nextTitle={isVideo && !isPage ? nextVideo?.title ?? null : nextEp?.title ?? null}
            nextThumb={isVideo ? nextVideo?.thumbnail : undefined}
            autoplay={(isVideo && !isPage) || autoplay}
            onSourceError={() => { if (active) markFailed(active) }}
            onRetry={retry}
            onAdvance={isVideo && !isPage ? advanceVideo : advance}
            onPosition={at => { setPosition(at); if (at > 0) setPlayed(source?.url ?? null) }}
          />
        )}
      </InPortal>
      )}

      {/* The glass header every page has. Only the visible view renders it:
          a second, hidden one (playing while another title is browsed) would
          otherwise add a second card and desktop portal. */}
      {visible && (
        <PageHeader
          title={shownName}
          wrapTitle
          inPage
          // Real history back, so a search (with its query and filters in the
          // URL) is restored exactly; fall back to search on a deep link.
          onBack={() => { if (history.length > 1) history.back(); else navigate('search') }}
          status={statusLine}
          actions={detail ? (layout => (
            <>
              {!isVideo && !isFolder && <WatchToggle
                pageUrl={sourceUrl}
                source={sourceId}
                seriesName={seriesName}
                posterUrl={posterUrl}
                isFilm={Boolean(detail.is_film)}
                variant="button"
                className={layout === 'phone' ? 'flex-1 px-1! text-xs! gap-1.5!' : ''}
              />}
              {!isFolder && <SaveToggles
                variant={layout === 'phone' ? 'chip' : 'glass'}
                entry={{
                  series: seriesName,
                  season,
                  label: seriesName,
                  poster_url: posterUrl,
                  page_url: sourceUrl,
                  lang: activeLang,
                  source: sourceId,
                }}
              />}
            </>
          )) : undefined}
        />
      )}

      {loading && !detail && <p className="text-base-content/60">Loading…</p>}
      {error && <p role="alert" className="text-error">{error}</p>}

      {detail && detail.episodes.length === 0 && (
        <EmptyState
          title="No version available"
          message="There is no VF / VOSTFR / VO version of this title to play or download."
        />
      )}

      {/* A dead or empty listing is exactly when switching site matters most,
          and the player layout below is not rendered then — so surface the
          source on its own here. With episodes on screen it already has a
          place in that layout, and a copy here would push the player down. */}
      {(error || detail) && !detail?.episodes.length && sourceControl}

      {detail && detail.episodes.length > 0 && (
        <div
          className={`flex flex-col gap-4 lg:grid lg:items-start lg:gap-5 lg:transition-[grid-template-columns] lg:duration-[180ms] ease-smooth motion-reduce:transition-none ${
            isSingle
              // A video is as wide as lets its title and buttons fit in the window with it; the bar has the rest,
              // kept free while the channel loads so that the player doesn't shrink under the pointer.
              ? side || (video && !upNext.channel) ? 'lg:grid-cols-[minmax(0,max(28rem,calc((100dvh-11.5rem)*16/9)))_minmax(20rem,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)]'
              : collapsed ? 'lg:grid-cols-[minmax(0,1fr)_5.25rem] lg:[--col-w:5.25rem]' : 'lg:grid-cols-[minmax(0,1fr)_24rem] lg:[--col-w:24rem]'
          }`}
        >
          {/* Now playing: the player first, then one line saying what plays and
              where it goes. */}
          <div ref={column} className="relative min-w-0 flex flex-col gap-3 lg:isolate scroll-mt-[env(safe-area-inset-top)]">
            {/* On touch, the player dims while the playlist sheet is open; tapping it closes the sheet. */}
            {!fine && (
              <div
                onClick={() => setPeek(false)}
                aria-hidden="true"
                className={`hidden lg:block absolute inset-0 z-20 rounded-box bg-black/45 transition-opacity duration-[180ms] ease-smooth ${
                  peek && collapsed ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />
            )}
            {/* Below desktop it docks with its bottom third showing (see dock
                above); static on desktop. The browser always plays the browsed
                episode; casting to a TV is a separate, non-disruptive action
                (see OutputSwitcher). */}
            <div
              className="sticky top-[env(safe-area-inset-top)] z-20 mx-[calc(-1*var(--gutter))] px-(--gutter) py-2 bg-base-100 lg:static lg:z-auto lg:mx-0 lg:px-0 lg:py-0 lg:bg-transparent"
              style={dock.top ? { top: dock.top } : undefined}
            >
              {/* As it docks the picture dims, through the video alone so the
                  controls and captions stay sharp; docked, the control row's
                  title gives its place to the play button below. */}
              <div className="relative">
              {/* Under the frame and, on desktop, the line below it. It dims with the picture as the player docks. */}
              {visible && !pipWindow && playerNode && current && (
                <div className="absolute left-0 top-0 lg:-z-10" style={{ opacity: playbackSheet ? 1 : 1 - 0.65 * dock.progress }}>
                  <PictureAura box={() => playerBox.current} />
                </div>
              )}
              <div
                ref={playerBox}
                className={`relative aspect-video rounded-box overflow-hidden bg-base-200 [&_video]:[filter:brightness(var(--dock-dim,1))] ${
                  docked ? '[&_.vds-chapter-title]:invisible' : ''
                }`}
                style={{ '--dock-dim': playbackSheet ? 1 : 1 - 0.65 * dock.progress } as CSSProperties}
              >
                {/* Only claim the shared video node while visible; when minimised
                    the mini-player owns it. */}
                {visible && (pipWindow && current ? (
                  // The player is in the floating window; this spot must not
                  // offer to start playback, which would look like a restart.
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-base-content/60 text-sm">
                    <span>Playing in picture-in-picture</span>
                    <button className="btn btn-sm" onClick={closePiP}>Bring it back</button>
                  </div>
                ) : playerNode && current ? (
                  <OutPortal node={playerNode} morph />
                ) : current ? (
                  // Browsing only: nothing has been claimed or started, so the
                  // poster stands in for the player until playback is asked for.
                  <button
                    onClick={() => requestPlayback(current.number)}
                    className="group relative w-full h-full flex items-center justify-center"
                    aria-label={`Play ${current.title}`}
                  >
                    {(meta?.backdrop_url || posterUrl) && (
                      <img
                        src={meta?.backdrop_url || posterUrl}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover opacity-40"
                      />
                    )}
                    <span className="relative flex items-center justify-center w-16 h-16 rounded-full bg-primary text-primary-content transition-transform group-hover:scale-105">
                      <svg className="w-7 h-7 ml-1" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </span>
                  </button>
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-base-content/40 text-sm">
                    Select an episode to start
                  </div>
                ))}
                {docked && (
                  <>
                    {/* Tapping the dimmed picture brings the whole player back. */}
                    <button
                      type="button"
                      onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}
                      aria-label="Show the whole player"
                      className="lg:hidden absolute inset-x-0 top-0 h-[72%] z-10 flex items-end justify-center pb-1"
                    >
                      <span aria-hidden="true" className="w-10 h-1 rounded-full bg-base-content/50" />
                    </button>
                    {/* The phone player's own play button sits mid-picture,
                        which the dock cuts off; this one stands in for it. */}
                    {playing && controls && (
                      <button
                        type="button"
                        onClick={controls.playPause}
                        aria-label={controls.isPaused ? 'Play' : 'Pause'}
                        className="lg:hidden absolute left-1/2 -translate-x-1/2 top-[calc(66.7%+0.5rem)] z-10 btn btn-circle btn-sm bg-base-100/80 border-0"
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          {controls.isPaused
                            ? <path d="M8 5v14l11-7z" />
                            : <path d="M6 5h4v14H6zM14 5h4v14h-4z" />}
                        </svg>
                      </button>
                    )}
                  </>
                )}
              </div>
              </div>
            </div>

            {/* The line under the player: what plays, its version, then where it
                goes and how it plays (docs/SPEC-below-player.md). Casting lives in
                OutputSwitcher, so while playing the whole line is its row. */}
            <div className="flex flex-col gap-2.5">
              {playing && current ? (
                <OutputSwitcher
                  episodes={castFrom ?? playlist}
                  index={castFrom ? 0 : index}
                  source={source}
                  autoplay={autoplay}
                  handoffAt={position}
                  dead={sourceFailed}
                  version={version}
                >
                  {lineLead}
                  {popOut}
                  <button
                    type="button"
                    ref={playbackButton}
                    onClick={() => setPlaybackOpen(!playbackOpen)}
                    aria-haspopup="dialog"
                    aria-expanded={playbackShown}
                    title="Quality, frame rate, AI frames, and how it plays"
                    className={`btn btn-sm gap-1.5 max-lg:h-11 max-lg:flex-1 ${playbackShown ? 'ring-2 ring-primary/70' : ''}`}
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
                    </svg>
                    Playback
                    <span aria-hidden={speed === 1} className={`-ml-1.5 grid transition-[grid-template-columns,opacity] duration-160 ease-smooth motion-reduce:transition-none ${speed === 1 ? 'grid-cols-[0fr] opacity-0' : 'grid-cols-[1fr]'}`}>
                      <span className="min-w-0 overflow-hidden whitespace-nowrap font-semibold tabular-nums text-primary">
                        <span className="block pl-1.5">{slowedTo}×</span>
                      </span>
                    </span>
                  </button>
                  {wide && downloadButton()}
                </OutputSwitcher>
              ) : (
                <div className="flex items-center gap-2">
                  {lineLead}
                  {wide && downloadButton('ml-auto')}
                </div>
              )}

              {(retrying || sourceFailed) && (
                <div role="status" className="animate-verdict motion-reduce:animate-none flex items-center gap-2.5 rounded-box px-3 py-2 text-sm bg-warning/12 border border-warning/40">
                  {retrying
                    ? <span className="loading loading-spinner loading-xs text-warning shrink-0" />
                    : (
                      <svg className="w-4 h-4 shrink-0 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                      </svg>
                    )}
                  <span className="flex-1 min-w-0">
                    {retrying
                      ? <>A source didn't answer. Trying <b className="font-semibold">{activeHost} on {site}</b>…</>
                      : 'No source answered.'}
                  </span>
                  <button type="button" className="btn btn-sm relative hit" onClick={() => setSourcesOpen(true)}>Choose source</button>
                </div>
              )}

              {/* This title on a TV: where, in what, and the way back. */}
              {tv && tv.episode.page_url === current?.page_url && !sameEpisode(tv.episode, current) && (
                <div role="status" className="animate-verdict motion-reduce:animate-none flex items-center gap-2.5 rounded-box px-3 py-2 text-sm bg-primary/12 border border-primary/40">
                  <svg className="w-4 h-4 shrink-0 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6M2 12a9 9 0 0 1 8 8M2 16a5 5 0 0 1 4 4M2 20h.01" />
                  </svg>
                  <span className="flex-1 min-w-0 truncate">
                    On <b className="font-semibold">{tv.device}</b>
                    {tv.episode.number !== current?.number && !isSingle && ` · E${String(tv.episode.number).padStart(2, '0')}`}
                    {' · '}{tv.episode.lang.toUpperCase()}
                  </span>
                  <button type="button" className="btn btn-sm relative hit" onClick={tv.bringBack}>Watch here</button>
                </div>
              )}

              {diskFile && (
                <div className="animate-verdict motion-reduce:animate-none flex items-center gap-3 rounded-box bg-base-200 px-3 py-2.5 text-sm">
                  <code className="flex-1 min-w-0 truncate font-mono text-xs opacity-70">{diskFile.path}</code>
                  <span>{fmtSize(diskFile.size)}</span>
                  <span className="text-base-content/55">Downloaded</span>
                </div>
              )}
            </div>

            {/* Desktop: about the title, under a hairline. Nothing without a TMDB match. */}
            {about && (
              <div className="hidden lg:block border-t border-base-300 pt-4 mt-1">
                <TitleHeader meta={meta} navigate={navigate} />
              </div>
            )}

            {/* Phone: episodes, about and sources, one tab at a time. A title with
                only its sources (a file with no TMDB match) shows them without tabs. */}
            <div className="lg:hidden scroll-mt-24" ref={tabsBox}>
              {tabs.length > 0 && <SwipeTabs
                tabs={tabs.map(id => ({ id, label: id[0].toUpperCase() + id.slice(1) }))}
                tab={shownTab}
                onTab={setTab}
                top={underPlayer}
                className="mt-3 [--bleed:var(--gutter)]"
                page={id => id === 'episodes' ? (
                  // Bounded to the space between the docked player and the
                  // dock, so the list scrolls inside itself, opens on the episode
                  // playing.
                  <div className="h-[calc(100dvh-4.5rem-var(--dock-clear)-(100vw-2rem)*3/16)] min-h-72 flex flex-col rounded-box bg-base-200 overflow-hidden">
                    <div className="flex-1 min-h-0">{renderList(false)}</div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    <TitleHeader meta={meta} navigate={navigate} />
                  </div>
                )}
              />}
            </div>

          </div>

          {/* Desktop queue. Pinned, it is a column with the episode playing and what
              comes next; collapsed, a glass rail whose list opens over the player on hover
              (see docs/SPEC-watch-page.md, C). */}
          {!isSingle && (
            // The grid cell that keeps the column's place; the column itself is fixed.
            <div className="hidden lg:block lg:h-[calc(100dvh-7.25rem)]">
            <div
              {...peekProps}
              // Touch: a tap on the rail (not on one of its buttons) opens the list.
              onClick={e => {
                const hit = e.target as Element
                if (fine || !collapsed || peek) return
                if (hit.closest('button') && !hit.closest('[data-rail-open]')) return
                setPeek(true)
              }}
              // Pinned to the viewport below the header card (itself pinned at 0.75rem,
              // 4rem tall), so the two never move against each other; a sticky column
              // is pushed up by the page's bottom padding, under the card.
              className="relative lg:fixed lg:top-24 lg:z-30 lg:w-(--col-w) lg:h-[calc(100dvh-7.25rem)] lg:transition-[width] lg:duration-[180ms] ease-smooth motion-reduce:transition-none"
            >
              <PlaylistRail
                aiOf={aiOf}
                season={season}
                episodes={detail.episodes}
                seasons={showSeasons}
                seasonLists={seasonLists}
                currentNumber={currentNumber}
                nextLabel={nextLabel}
                shuffle={shuffleOn}
                nextNumber={nextEp?.number}
                onShuffle={setShuffle}
                autoplay={autoplay}
                onAutoplay={setAutoplay}
                watchOf={watchOf}
                onPlay={selectEpisode}
                onPlayOther={switchSeason}
                onNext={playNext}
                onOpen={() => setPeek(true)}
                hidden={!collapsed || peek}
                leaving={!collapsed}
              />
              <div
                inert={collapsed && !peek}
                className={`absolute top-0 right-0 h-full w-96 z-30 overflow-hidden flex flex-col transition-[opacity,translate,filter,background-color,box-shadow,border-radius] ease-smooth motion-reduce:[filter:none] ${
                  collapsed ? 'glass rounded-2xl' : 'bg-base-200 rounded-box'
                } ${
                  !collapsed || peek
                    ? 'duration-[180ms] [filter:none]'
                    : 'duration-[140ms] opacity-0 translate-x-3 pointer-events-none [filter:blur(10px)]'
                }`}
              >
                <div className="flex-1 min-h-0">{renderList(true)}</div>
              </div>
            </div>
            </div>
          )}

          {/* A video: what plays next and what else to watch, as tall as the window
              beside the player (the margin takes back what would make the page scroll);
              under it on phones, where the page does. */}
          {side && (
            <aside aria-label="What to watch next" className="flex flex-col rounded-box bg-base-200 lg:sticky lg:top-24 lg:-mb-5 lg:h-[calc(100dvh-7.25rem)] lg:overflow-hidden">
              <UpNext upNext={upNext} onOpen={openVideo} />
              {upNext.channel && <ExploreHere key={sourceUrl} video={video} channel={upNext.channel} upNext={upNext} onOpen={card => { openCard(card); scrollTo({ top: 0 }) }} />}
            </aside>
          )}

        </div>
      )}

      {/* Beside the player, never over the phone's: tuning playback means watching it. */}
      {wide ? (
        <Popover id="playback-panel" label="Playback" open={playbackShown} onClose={closePlayback} anchor={playbackButton} keep={playerBox}>
          {playbackPanel}
        </Popover>
      ) : (
        <>
          {playbackSheet && <PlayerToTop column={column} />}
          <BottomSheet title="Playback" open={playbackSheet} onClose={closePlayback} below={playerBox}>
            {playbackPanel}
          </BottomSheet>
        </>
      )}
      {wide ? (
        <Popover
          id="download-panel" label="Download" open={downloadShown} onClose={closeDownload} anchor={downloadAnchor}
          className="flex w-125 flex-col overflow-hidden! rounded-[20px]! border-white/9! bg-[hsl(205_60%_10%/.86)]! p-4.5 backdrop-blur-[28px] backdrop-saturate-140"
        >
          {downloadPanel}
        </Popover>
      ) : (
        <BottomSheet
          title="Download" heading={false} open={downloadShown} onClose={closeDownload}
          className="flex max-h-[92dvh]! flex-col overflow-hidden! bg-[hsl(205_50%_9%/.95)]!"
        >
          {downloadPanel}
        </BottomSheet>
      )}
    </div>
  )
}
