import { useCallback, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import type { DownloadJob, DownloadedFile, DownloadedTitle, SeasonCard, WatcherEvent } from './api'
import { DOWNLOADED_SOURCE, FOLDER_SOURCE, downloadedPageUrl, downloadedThumbUrl, folderPageUrl } from './api'
import { folderOf, segments } from './browsePath'
import { setShuffle } from './useShuffle'
import { useStorages } from './storageChoice'
import { loadCast } from './cast'
import { refreshDlna } from './dlnaControl'
import AppShell from './components/AppShell'
import NowCastingBar from './components/cast/NowCastingBar'
import MusicPlayer from './components/music/MusicPlayer'
import MiniPlayer from './components/watch/MiniPlayer'
import { hydrateLibrary } from './hydrateLibrary'
import { DocumentPiPPortal } from './documentPiP'
import { usePiPWindow } from './pipSession'
import { createPortalNode } from './portalNode'
import { gateRoute, useRoute, type Navigate } from './nav'
import { clearPullback, usePullback } from './pullback'
import { useDownloadJobs } from './useDownloadJobs'
import { useSettings } from './useSettings'
import { pickCatalog, rememberCatalog, useCatalogs } from './useCatalogs'
import { refreshNotifications, useUnreadCount, watchParamsForEvent } from './notifications'
import MediaView from './views/MediaView'
import HomeView from './views/HomeView'
import LibraryView from './views/LibraryView'
import NotificationsView from './views/NotificationsView'
import PersonView from './views/PersonView'
import ChannelView from './views/ChannelView'
import CreatorsView from './views/CreatorsView'
import SearchView from './views/SearchView'
import { DiscoverMenu } from './components/discover/SourcePicker'
import DesktopSearch from './components/search/DesktopSearch'
import { type Kind, parseKind, rememberSearch } from './titleSearch'
import LabMusicView from './views/LabMusicView'
import MusicView from './views/MusicView'
import HarmonyBasics from './components/music/harmony/HarmonyBasics'
import KeyCard from './components/music/harmony/KeyCard'
import SettingsView from './views/settings/SettingsView'
import WatchView from './views/WatchView'
import LanWarningModal from './components/LanWarningModal'
import { isLoopback, useServerLan } from './serverLan'
import { useActiveServerWatch } from './servers'
import { downloadedSnapshot, playsAs, versionParam } from './downloadedLibrary'
import { fileProgressIn, pickUp } from './mediaItems'
import { watchSnapshot } from './watchState'
import { LISTEN_SOURCE, audioFolders, goingFolders, lastPlayed } from './listen'
import { listenTo, useListening, useShownHere } from './listenPlayer'
import ListenBar from './components/media/listen/ListenBar'
import ListenView from './views/ListenView'
import { rememberPages } from './titlePages'

type WatchFields = Record<string, string | number | undefined>

/** A show's seasons are separate pages but one title: the view is keyed by the
 *  title, so moving between its seasons keeps the page (and the player) mounted. */
function titleKey(rec: WatchFields): string {
  return `${rec.src ?? 'fstream'}|${rec.t}`
}

/** Field-by-field equality for the open-watch record. */
function sameWatch(a: WatchFields | null, b: WatchFields): boolean {
  if (!a) return false
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) if (a[key] !== b[key]) return false
  return true
}

export default function App() {
  const [routed, rawNavigate] = useRoute()
  const storages = useStorages()
  const [settings, updateSettings] = useSettings()
  const route = gateRoute(routed, !!settings.lab)
  const catalogs = useCatalogs(settings)
  // The catalogue Discover shows: the URL's, else the last one browsed.
  const catalogId = pickCatalog(catalogs, route.view === 'search' ? route.params.get('cat') : null)
  useEffect(() => { if (catalogId) rememberCatalog(catalogId) }, [catalogId])

  // Opened on localhost because phones and TVs can't reach the server: say why,
  // once per problem and session.
  const [serverLan, recheckLan] = useServerLan()
  // The other sestudio in use, if any, for the "via" chip and its down card.
  useActiveServerWatch()
  const [lanDismissed, setLanDismissed] = useState(() => sessionStorage.getItem('lanWarning'))
  const lanProblem = serverLan?.lan?.problem
  const showLanWarning = !!lanProblem && isLoopback(window.location.hostname) && lanDismissed !== lanProblem

  const [downloadTick, setDownloadTick] = useState(0)
  const [skippedJobs, setSkippedJobs] = useState<DownloadJob[]>([])

  // The watch view stays mounted while a title is open so its player keeps
  // playing when you browse away (mini-player, #20). The shared node hosts the
  // relocatable <video>.
  //
  // Two titles can be open at once: `browseWatch` is the one the watch route
  // shows, `playingWatch` the one that owns the player. They are the same title
  // unless "play on open" is off, in which case opening a title only browses it
  // and whatever was playing keeps playing until you press play.
  type WatchRecord = Record<string, string | number | undefined>
  const [browseWatch, setBrowseWatch] = useState<WatchRecord | null>(null)
  const [playingWatch, setPlayingWatch] = useState<WatchRecord | null>(null)
  const [playerNode] = useState(createPortalNode)
  // While a PiP window holds the player, no in-page mount point may claim it.
  const pipWindow = usePiPWindow()
  // An audio file listened to, whatever page is open.
  const heard = useListening()
  const heardHere = useShownHere()

  // Morph the player between the pane and the mini-player when navigating across
  // the watch boundary (#20). Falls back to an instant switch where View
  // Transitions aren't supported or the user prefers reduced motion.
  const navigate = useCallback<Navigate>((view, params) => {
    const crosses = (route.view === 'watch') !== (view === 'watch')
    const startVT = (document as Document & {
      startViewTransition?: (cb: () => void) => unknown
    }).startViewTransition
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (crosses && playingWatch && startVT && !reduce) {
      startVT.call(document, () => flushSync(() => rawNavigate(view, params)))
    } else {
      rawNavigate(view, params)
    }
  }, [route.view, playingWatch, rawNavigate])

  const downloads = useDownloadJobs(downloadTick, () => setSkippedJobs([]))
  const pullback = usePullback()
  // Subscribed here rather than only in the view, so the nav badge is live on
  // every screen — the whole point of a watcher is hearing about it unprompted.
  const unread = useUnreadCount()

  // On load: init the Cast SDK (rejoins an existing Chromecast session) and
  // check for an active DLNA session, so both control bars reappear after reload.
  useEffect(() => { loadCast(); refreshDlna(); void hydrateLibrary(); void refreshNotifications() }, [])

  // Cross-device freshness: re-pull the library when the tab regains focus, so
  // a change made on another device shows up here (#24). Watchers fire on the
  // server's own schedule with nothing pushing the result, so the timeline wants
  // the same treatment.
  useEffect(() => {
    const onFocus = () => { void hydrateLibrary(); void refreshNotifications() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  // Track the open watch title so the view (and its player) survives navigating
  // away (mini-player, #20). Derived during render — set only when the watch
  // URL actually changes, so it doesn't loop or remount unnecessarily.
  if (route.view === 'watch') {
    const u = route.params.get('u') ?? ''
    const opened: WatchRecord = {
      u,
      t: route.params.get('t') ?? '',
      p: route.params.get('p') ?? '',
      lang: route.params.get('lang') || settings.lang,
      ep: route.params.has('ep') ? Number(route.params.get('ep')) : undefined,
      f: route.params.get('f') ?? undefined,
      v: route.params.get('v') ?? undefined,
      alt: route.params.get('alt') ?? undefined,
      src: route.params.get('src') ?? undefined,
      altsrc: route.params.get('altsrc') ?? undefined,
    }
    // Every field, not just the URL. Switching source by clicking a language
    // badge can land on the same page_url with a different lang, and comparing
    // `u` alone dropped that navigation entirely — the hash changed and the
    // view did not. Comparing the whole record is also what stops this from
    // looping, since it only sets state when something actually differs.
    if (u && !sameWatch(browseWatch, opened)) {
      setBrowseWatch(opened)
      // Play on open, but never over something: whatever is already playing
      // keeps the player until it is closed, and this title is only browsed.
      // Off, nothing is ever claimed automatically.
      if (settings.autoplay_on_open !== false && !playingWatch) setPlayingWatch(opened)
    }
  }

  // Both records point at the same title unless a second one is being browsed.
  const browsingPlaying = !!playingWatch && !!browseWatch && playingWatch.u === browseWatch.u
  // One keyed list, so promoting the browsed title to the playing one reuses
  // its mounted view (and its selected episode) instead of remounting it.
  const watchViews: { rec: WatchRecord; owner: boolean; visible: boolean }[] = [
    ...(playingWatch
      ? [{ rec: playingWatch, owner: true, visible: route.view === 'watch' && browsingPlaying }]
      : []),
    ...(browseWatch && !browsingPlaying
      ? [{ rec: browseWatch, owner: false, visible: route.view === 'watch' }]
      : []),
  ]

  const openCatalog = (id: string) => navigate('search', { cat: id })
  /** The rail's Discover: TMDB with Good & recent on, whatever was browsed last.
   *  The two filters are the preset's own (`_GOOD_AND_RECENT` in catalogs.py). */
  const openDiscover = () => catalogs.some(c => c.id === 'tmdb')
    ? navigate('search', { cat: 'tmdb', years: 'last:12', score: '7,10' })
    : navigate('search')

  /** Open a title in the watch view. Identity travels in the URL so the route
   *  is self-contained (SeasonDetail carries no series name or poster). */
  function openTitle(card: SeasonCard, episode: number, lang: string) {
    // A folder of audio: the file played last in it.
    if (card.source === LISTEN_SOURCE) {
      const watched = watchSnapshot()
      const going = goingFolders(audioFolders(downloadedSnapshot(), watched), watched).find(g => g.folder.key === card.page_url)
      const last = going ? { storage: going.folder.storage, path: going.path } : lastPlayed(card.page_url, Object.values(watched))
      if (last) listen(last.storage, last.path)
      return
    }
    // `alt` and `altsrc` are paired positionally, so both come from `alts`.
    const alts = card.alts?.length ? card.alts : undefined
    rememberPages(card)
    navigate('watch', {
      u: card.page_url,
      t: card.series_name,
      p: card.poster_url,
      lang,
      ep: episode || undefined,
      src: card.source,
      alt: alts ? alts.map(a => a.page_url).join('|') : undefined,
      altsrc: alts ? alts.map(a => a.source ?? 'fstream').join('|') : undefined,
    })
  }

  // TV → browser pull-back: land in the watch view on the same episode, which
  // resumes from the position the cast controller saved.
  useEffect(() => {
    if (!pullback) return
    const ep = pullback.episodes[pullback.index]
    clearPullback()
    if (!ep) return
    navigate('watch', {
      u: ep.page_url, t: ep.series_name, p: ep.poster_url, lang: ep.lang, ep: ep.number,
      src: ep.source,
    })
    // navigate is stable enough for this one-shot handoff; re-running on every
    // render would fight the user's own navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pullback])

  /** Open the title a watcher event points at, at that episode and language.
   *  Shared by the Activity feed and Home's peek. */
  function openEvent(event: WatcherEvent) {
    navigate('watch', watchParamsForEvent(event, settings.lang))
  }

  /** Run a source search for a title (browse rows, discover, similar titles).
   *  The query travels in the URL, so back returns to where it was clicked.
   *
   *  A known release year travels with it as a release window, so searching
   *  for a remake doesn't surface the original under the same name. The window
   *  is a year either side: sources date a listing by its local release, which
   *  routinely lands a year off, while a remake is decades away. It shows in
   *  the search view's filter row and can be cleared there. */
  /** The full results page for a typed search, narrowed to a kind. */
  function searchTitles(term: string, kind: Kind) {
    rememberSearch(term, kind)
    navigate('search', { q: term, only: kind === 'all' ? undefined : kind })
  }

  function searchFor(term: string, year?: number) {
    navigate('search', {
      q: term,
      ...(year ? { from: `${year - 1}-01-01`, to: `${year + 1}-12-31` } : {}),
    })
  }

  /** Open a downloaded title on its own page, so the full episode list and the
   *  language switcher come with it; the local copy is preferred there. */
  function openDownloadedTitle(title: DownloadedTitle, picked?: DownloadedFile) {
    if (picked?.kind === 'audio') { playInFolder(picked); return }
    // With no file picked, where it was left: the first episode only when it is new.
    const file = picked ?? pickUp(
      [...title.files].sort((a, b) => a.number - b.number), f => fileProgressIn({ title, file: f }, watchSnapshot()))
    // The watch page knows a file by its number, language and version. One that shares
    // all three with another (extras with no number, a second copy) plays in its folder.
    if (picked && !title.page_url && !playsAs(title, picked)) { playInFolder(picked); return }
    // A title downloaded before its page was recorded has no site page to go
    // back to, so it opens on a stand-in URL the season is built from the files
    // for. Either way this is the ordinary watch route: same episode list, same
    // player, and the copy on disk is what gets played.
    const remote = Boolean(title.page_url)
    navigate('watch', {
      u: remote ? title.page_url : downloadedPageUrl(title.series, title.season),
      t: title.series,
      // No recorded poster: the frame grab the shelf shows, so the Watching
      // row this play creates has the same picture.
      p: title.poster_url || (title.files[0] ? downloadedThumbUrl(title.files[0].path) : ''),
      lang: file?.lang || title.langs[0] || settings.lang,
      ep: file?.number || undefined,
      v: file && versionParam(title, file),
      src: remote ? title.source || undefined : DOWNLOADED_SOURCE,
    })
  }

  /** Listen to an audio file of Media. The address says which, but for a private one. */
  function listen(storage: string, path: string, at?: number) {
    const hidden = !!storages.find(s => s.id === storage)?.private
    void listenTo(storage, path, { private: hidden, at })
    navigate('listen', hidden ? {} : { s: storage, p: path })
  }

  /** Play one file with its folder as the season. */
  const playInFolder = (file: DownloadedFile) => file.kind === 'audio'
    ? listen(file.storage ?? 'local', file.rel ?? file.path)
    : openFolderSeason(file.storage ?? 'local', folderOf(file.rel ?? file.path), { file: file.rel ?? file.path })
  /** Play a folder as one season (docs/SPEC-browse-only.md). With `file`, it opens
   *  at that file (its path in the storage): the season is only listed once the
   *  watch page loads, so the file travels as `f` and becomes an episode number there. */
  function openFolderSeason(storage: string, path: string, opts: { shuffle?: boolean; file?: string } = {}) {
    if (opts.shuffle !== undefined) setShuffle(opts.shuffle)
    navigate('watch', {
      u: folderPageUrl(storage, path),
      t: segments(path).pop() ?? storages.find(s => s.id === storage)?.label ?? storage,
      p: '',
      lang: settings.lang,
      src: FOLDER_SOURCE,
      f: opts.file,
    })
  }

  const allJobs = [
    ...downloads.jobs,
    ...skippedJobs.filter(s => !downloads.jobs.some(j => j.episode_name === s.episode_name)),
  ]

  return (
    <>
      <AppShell
        view={route.view}
        onNavigate={v => (v === 'search' ? openDiscover() : navigate(v))}
        downloadBadge={downloads.activeCount}
        unreadBadge={unread}
        onOpenSettings={() => navigate('settings')}
        catalogs={catalogs}
        catalogId={route.view === 'search' && !route.params.get('q') ? catalogId : ''}
        onOpenCatalog={openCatalog}
        searchBar={
          // Music searches in its explorer; the empty slot keeps the header card (title, New playlist, bell).
          route.view === 'music' ? <span aria-hidden="true" /> : <DesktopSearch
            // A fresh bar per visit, holding the query and kind of the page it is on.
            key={route.visit}
            catalogs={catalogs}
            merge={{
              preferredSite: settings.preferred_site,
              mergeByTmdb: settings.tmdb_configured && settings.tmdb_group,
              collapseSeasons: settings.collapse_seasons !== false,
            }}
            query={route.view === 'search' ? route.params.get('q') ?? '' : ''}
            kind={parseKind(route.params.get('only'))}
            onOpenCard={card => openTitle(card, 0, settings.lang)}
            onSearch={searchTitles}
          />
        }
      >
        {route.view === 'home' && (
          <HomeView
            settings={settings}
            onOpen={openTitle}
            onNavigate={navigate}
            onSearchTerm={searchFor}
            catalogId={catalogId}
            catalogLabel={catalogs.find(c => c.id === catalogId)?.label ?? ''}
            onOpenCatalog={openCatalog}
            onOpenEvent={openEvent}
            jobs={downloads.jobs}
            onOpenDownloaded={openDownloadedTitle}
          />
        )}
        {route.view === 'search' && (
          <SearchView
            // Remount on every navigation (a catalogue, back), so the view
            // re-seeds itself from the URL: typing rewrites the entry quietly,
            // so the URL a catalogue link lands on may look unchanged to it.
            key={route.visit}
            settings={settings}
            params={route.params}
            onOpenDetail={card => openTitle(card, 0, settings.lang)}
            onUpdateSettings={updateSettings}
            onSearchTerm={searchFor}
            catalogs={catalogs}
            catalogId={catalogId}
            onSearch={searchTitles}
            onOpenPerson={id => navigate('person', { id })}
            onOpenDownloaded={openDownloadedTitle}
            onJobsCreated={() => setDownloadTick(t => t + 1)}
            onSkipped={jobs => setSkippedJobs(prev => [...prev, ...jobs])}
          />
        )}
        {route.view === 'lab/music' && <LabMusicView />}
        {route.view === 'music' && <MusicView params={route.params} navigate={navigate} />}
        {route.view === 'creators' && (
          <CreatorsView
            source={route.params.get('src') ?? ''}
            onOpen={card => openTitle(card, 0, settings.lang)}
            navigate={navigate}
          />
        )}
        {route.view === 'listen' && <ListenView params={route.params} first={route.visit === 1} navigate={navigate} onQueued={() => setDownloadTick(t => t + 1)} />}
        {route.view === 'channel' && (
          <ChannelView
            key={route.params.get('u') ?? ''}
            url={route.params.get('u') ?? ''}
            tab={route.params.get('tab') ?? ''}
            onOpen={card => openTitle(card, 0, settings.lang)}
          />
        )}
        {route.view === 'person' && (
          <PersonView
            key={route.params.get('id') ?? ''}
            personId={Number(route.params.get('id'))}
            navigate={navigate}
          />
        )}
        {route.view === 'library' && (
          <LibraryView
            settings={settings}
            onOpen={openTitle}
            onNavigate={navigate}
          />
        )}
        {route.view === 'notifications' && (
          <NotificationsView
            tmdbConfigured={settings.tmdb_configured}
            onOpen={openEvent}
            navigate={navigate}
          />
        )}
        {route.view === 'settings' && (
          <SettingsView section={route.params.get('s')} settings={settings} onUpdate={updateSettings} />
        )}
        {route.view === 'media' && (
          <MediaView
            downloads={{ ...downloads, jobs: allJobs }}
            onNavigate={navigate}
            canDelete={settings.allow_file_deletion === true}
            onPlay={openDownloadedTitle}
            onPlayFile={playInFolder}
            onListen={listen}
            onQueued={() => setDownloadTick(t => t + 1)}
            onPlayFolder={(storage, path, shuffle) => openFolderSeason(storage, path, { shuffle })}
          />
        )}
        {/* Kept mounted (hidden off-route) so playback continues in the
            mini-player; remounts only when a different title is opened. */}
        {watchViews.map(({ rec, owner, visible }) => (
          <div
            // A browsed season of the title already playing is its own view.
            key={!owner && playingWatch && titleKey(playingWatch) === titleKey(rec) ? `browse|${rec.u}` : titleKey(rec)}
            hidden={!visible}
          >
            <WatchView
              pageUrl={String(rec.u ?? '')}
              source={rec.src ? String(rec.src) : undefined}
              altPageUrls={String(rec.alt ?? '').split('|').filter(Boolean)}
              altSources={String(rec.altsrc ?? '').split('|').filter(Boolean)}
              seriesName={String(rec.t ?? '')}
              posterUrl={String(rec.p ?? '')}
              lang={String(rec.lang || settings.lang)}
              episode={rec.ep !== undefined ? Number(rec.ep) : undefined}
              file={rec.f ? String(rec.f) : undefined}
              openVersion={rec.v ? String(rec.v) : undefined}
              visible={visible}
              playerNode={owner ? playerNode : null}
              onRequestPlayback={ep => setPlayingWatch(ep === undefined ? rec : { ...rec, ep })}
              onSwitchSeason={params => {
                // The record the route derives from these params, so the playing
                // title follows the move instead of being left on the old season.
                if (owner) {
                  setPlayingWatch({
                    u: params.u, t: params.t, p: params.p, lang: params.lang, ep: params.ep,
                    // The other sites travel along, on a site switch and on a season's.
                    alt: params.alt, src: params.src, altsrc: params.altsrc,
                  })
                }
                navigate('watch', params)
              }}
              settings={settings}
              onUpdateSettings={updateSettings}
              navigate={navigate}
              jobs={downloads.jobs}
              onCancelJob={downloads.cancel}
              onJobsCreated={() => setDownloadTick(t => t + 1)}
            />
          </div>
        ))}
        <DiscoverMenu
          catalogs={catalogs}
          catalogId={catalogId}
          onDiscover={route.view === 'search' && !route.params.get('q')}
          preferredSite={settings.preferred_site}
          mergeByTmdb={settings.tmdb_configured && settings.tmdb_group}
          collapseSeasons={settings.collapse_seasons !== false}
          onOpenCatalog={openCatalog}
          onOpenCard={card => openTitle(card, 0, settings.lang)}
          onSearchTerm={searchTitles}
        />
      </AppShell>

      {showLanWarning && serverLan?.lan && (
        <LanWarningModal
          lan={serverLan.lan}
          onRecheck={recheckLan}
          onClose={() => {
            sessionStorage.setItem('lanWarning', lanProblem)
            setLanDismissed(lanProblem)
          }}
        />
      )}

      {/* One persistent Now-Casting surface. Renders nothing
          unless a cast (Chromecast or DLNA) is active. The page of an audio
          file covers it, and drives its TV itself. */}
      {route.view !== 'listen' && <NowCastingBar navigate={navigate} />}

      <MusicPlayer onMusicPage={route.view === 'music'} />
      <HarmonyBasics />
      <KeyCard />

      {/* Minimised browser player — shown whenever the playing title is not the
          one on screen, which includes browsing a *different* title in the
          watch view ("play on open" off). */}
      {heard && !heard.away && !heard.screen && route.view !== 'listen' && !heardHere && <ListenBar file={heard} onOpen={() => listen(heard.storage, heard.path)} />}
      {playingWatch && !pipWindow && !(heard && !heard.away) && !(route.view === 'watch' && browsingPlaying) && (
        <MiniPlayer
          node={playerNode}
          onOpen={() => navigate('watch', playingWatch)}
          onClose={() => setPlayingWatch(null)}
        />
      )}

      {/* Holds the player node while a Document PiP window is open. Every other
          mount point releases it above, since only one may hold the node. */}
      <DocumentPiPPortal node={playerNode} />
    </>
  )
}
