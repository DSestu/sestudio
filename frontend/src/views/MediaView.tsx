import { useEffect, useState } from 'react'
import type { DownloadedFile, DownloadedTitle, FolderOrder } from '../api'
import StorageSwitcher from '../components/downloaded/StorageSwitcher'
import FilesMode from '../components/media/files/FilesMode'
import WatchMode from '../components/media/WatchMode'
import PageHeader from '../components/PageHeader'
import { SWIPE_PAGE, useSwipeTabs } from '../components/useSwipeTabs'
import { currentParams, patchParams, type View } from '../nav'
import { privateOpenNow } from '../privateMode'
import type { DownloadJobsApi } from '../useDownloadJobs'
import type { Place } from '../usePlace'

const TABS = [
  { id: 'watch', label: 'Watch' },
  { id: 'files', label: 'Files' },
] as const
type MediaTab = (typeof TABS)[number]['id']

const MODE_KEY = 'sestudio.mediaMode.v1'

/** The mode a link asks for, else the one Media was last left in. Older links to the
 *  downloads (*queue*) and to the files (*collection*) land in Files. */
function tabAsked(): MediaTab {
  const asked = currentParams().get('tab')
  if (asked) return asked === 'watch' ? 'watch' : 'files'
  try { return localStorage.getItem(MODE_KEY) === 'files' ? 'files' : 'watch' } catch { return 'watch' }
}
const downloadsAsked = () => currentParams().get('tab') === 'queue'

interface Props {
  downloads: DownloadJobsApi
  onNavigate: (v: View) => void
  canDelete: boolean
  onPlay: (title: DownloadedTitle, file: DownloadedFile) => void
  /** Play a file in its folder, as one season. */
  onPlayFile: (file: DownloadedFile, order?: FolderOrder) => void
  onPlayFolder: (storage: string, path: string, shuffle: boolean, order?: FolderOrder) => void
  /** Open an audio file, to listen to it. */
  onListen: (storage: string, path: string, at?: number) => void
  /** Files were sent to the queue from here. */
  onQueued: () => void
}

/** What there is to watch, and the files it is made of (docs/SPEC-media.md). */
export default function MediaView({ downloads, onNavigate, canDelete, ...play }: Props) {
  // Kept in the URL, so browser-back from a title reopens the tab it left.
  const [at, setAt] = useState(() => ({ tab: tabAsked(), forDownloads: downloadsAsked() }))
  useEffect(() => {
    const follow = () => setAt({ tab: tabAsked(), forDownloads: downloadsAsked() })
    window.addEventListener('popstate', follow)
    return () => window.removeEventListener('popstate', follow)
  }, [])

  function changeTab(tab: MediaTab) {
    setAt({ tab, forDownloads: false })
    patchParams({ tab })
    // Nothing is kept while private.
    if (!privateOpenNow()) try { localStorage.setItem(MODE_KEY, tab) } catch { /* only a nicety */ }
  }

  /** One step on from the sheet, so Back reopens it. */
  function showInFiles(place: Place, browsing?: { id: string; path: string }) {
    window.history.replaceState(window.history.state, '', '#/media?tab=watch')
    window.history.pushState({ __media: place, ...(browsing && { __browse: browsing }) }, '', '#/media?tab=files')
    setAt({ tab: 'files', forDownloads: false })
    window.scrollTo({ top: 0 })
  }

  const { activeCount } = downloads
  const { pager, pick, pill } = useSwipeTabs({
    tabs: TABS, tab: at.tab, onTab: changeTab, keep: false, className: SWIPE_PAGE,
    page: id => (
      <div role="tabpanel" id={`media-panel-${id}`} aria-label={TABS.find(t => t.id === id)?.label}>
        {id === 'watch'
          ? <WatchMode {...play} canDelete={canDelete} onShowInFiles={showInFiles} />
          : <FilesMode {...play} canDelete={canDelete} downloads={downloads} forDownloads={at.forDownloads} onSearch={() => onNavigate('search')} />}
      </div>
    ),
  })
  return (
    <div className="flex flex-col gap-5">
      {/* The page name and its tabs live in the top card. */}
      <PageHeader
        title="Media"
        status={activeCount > 0
          ? <><em className="not-italic text-primary font-semibold">{activeCount}</em> downloading</>
          : undefined}
        tabs={TABS.map(t => ({ ...t, count: t.id === 'files' && activeCount > 0 ? activeCount : undefined }))}
        tab={at.tab}
        onTab={pick}
        pillRef={pill}
        scope={<StorageSwitcher />}
      />
      {pager}
    </div>
  )
}
