import { useState, type ReactNode } from 'react'
import type { DownloadJob } from '../api'
import DownloadQueue from '../components/DownloadQueue'
import StorageSwitcher from '../components/downloaded/StorageSwitcher'
import EmptyState from '../components/EmptyState'
import PageHeader from '../components/PageHeader'
import { clearDeviceDownloads, useDeviceDownloads } from '../deviceDownloads'
import { currentParams, patchParams, type View } from '../nav'
import { privateOpenNow } from '../privateMode'
import { useTransfers } from '../transfers'

const TABS = [
  { id: 'watch', label: 'Watch' },
  { id: 'files', label: 'Files' },
  { id: 'queue', label: 'Queue' },
] as const
type MediaTab = (typeof TABS)[number]['id']

const MODE_KEY = 'sestudio.mediaMode.v1'

/** The tab a link asks for, else the mode Media was last left in. */
function openingTab(): MediaTab {
  const asked = currentParams().get('tab')
  const known = (id: string | null) => TABS.find(t => t.id === id)?.id
  // Collection became Files; a link kept to it still lands there.
  if (asked) return known(asked === 'collection' ? 'files' : asked) ?? 'watch'
  try { return known(localStorage.getItem(MODE_KEY)) ?? 'watch' } catch { return 'watch' }
}

interface Props {
  jobs: DownloadJob[]
  /** Jobs still running: opens the Queue tab, and its badge. */
  activeCount: number
  onCancel: (id: string) => void
  onClearHistory: () => void
  onNavigate: (v: View) => void
  /** What the finished jobs became: the downloaded-files listing. */
  downloadedLibrary: ReactNode
  /** The shelves to pick something to watch from. */
  watch: ReactNode
}

/** What there is to watch, the files it is made of, and what is on its way (docs/SPEC-media.md). */
export default function MediaView({
  jobs, activeCount, onCancel, onClearHistory, onNavigate, downloadedLibrary, watch,
}: Props) {
  const deviceDownloads = useDeviceDownloads()
  const transfers = useTransfers()
  // Kept in the URL, so browser-back from a title reopens the tab it left.
  const [tab, setTab] = useState(openingTab)

  function changeTab(next: MediaTab) {
    setTab(next)
    patchParams({ tab: next })
    // Downloads are looked in on, not a mode to come back to; nothing is kept while private.
    if (next !== 'queue' && !privateOpenNow()) try { localStorage.setItem(MODE_KEY, next) } catch { /* only a nicety */ }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* The page name and its tabs live in the top card. */}
      <PageHeader
        title="Media"
        status={activeCount > 0
          ? <><em className="not-italic text-primary font-semibold">{activeCount}</em> downloading</>
          : undefined}
        tabs={TABS.map(t => ({ ...t, count: t.id === 'queue' && activeCount > 0 ? activeCount : undefined }))}
        tab={tab}
        onTab={changeTab}
        scope={tab !== 'queue' ? <StorageSwitcher /> : undefined}
      />
      <div role="tabpanel" id={`media-panel-${tab}`} aria-label={TABS.find(t => t.id === tab)?.label}>
        {tab === 'watch' ? watch : tab === 'files' ? (
          downloadedLibrary
        ) : !jobs.length && !deviceDownloads.length && !transfers.length ? (
          <EmptyState
            title="No downloads yet"
            message="Pick a season or episode and choose “Download” — progress shows up here, whether it lands on the server or on this device."
            action={{ label: 'Search', onClick: () => onNavigate('search') }}
          />
        ) : (
          <DownloadQueue
            jobs={jobs}
            deviceDownloads={deviceDownloads}
            transfers={transfers}
            onCancel={onCancel}
            onClearHistory={() => { onClearHistory(); clearDeviceDownloads() }}
          />
        )}
      </div>
    </div>
  )
}
