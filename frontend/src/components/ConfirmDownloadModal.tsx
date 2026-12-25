import { useEffect, useMemo, useState } from 'react'
import { useStorages, videoStorages, whereOf } from '../storageChoice'
import { usePrivateOpen } from '../privateMode'
import { splitPrivate } from '../privateLists'
import { writable } from '../transfers'
import { StorageGlyph } from './downloaded/StorageSwitcher'
import { UnlockedLabel } from './private/LockButton'
import { checkDownloads, type DownloadDestination, type DownloadItem } from '../api'
import { firstImprove, improvedName, improveTime, improvesOf, playerImprove, totalLength, workTime, type Improve } from '../improve'
import { choicesOf } from '../playbackChoices'
import { useMediaOptions } from '../useMediaOptions'
import { useModalBack } from '../useModalBack'
import ResponsiveModal from './ResponsiveModal'
import { DEFAULT_HOST_ORDER, DEFAULT_SITE_ORDER } from '../downloadPrefs'
import RankRow from './RankRow'
import AiBadge from './AiBadge'
import Segments from './Segments'

export interface SiteOption {
  id: string
  label: string
}

interface Props {
  items: DownloadItem[]
  outputRoot: string
  existingFiles: Set<string>
  /** Sites this title can be fetched from; fewer than two hides the row. */
  siteOptions?: SiteOption[]
  /** Saved ranking, most-wanted first. Unranked entries are fallback. */
  preferredSites?: string[]
  preferredHosts?: string[]
  /** Every host that can be ranked, and the order "Reset" restores. */
  hostOptions?: string[]
  defaultHosts?: string[]
  defaultSites?: string[]
  /** Persist a changed ranking; absent hides the whole preference block. */
  onPreferences?: (patch: { preferred_sites?: string[]; preferred_hosts?: string[] }) => void
  /** Default destination from settings. */
  destination: DownloadDestination
  /** Offer "Audio only" when every item is a YouTube video. */
  audioOption?: boolean
  /** The video on screen, for what it can be improved to; omitted when none is. */
  playing?: {
    url?: string
    /** What the player is set to, offered first. */
    fps: number
    quality: number | undefined
    seconds: number
    /** How long a ticked video is, 0 when unknown. */
    secondsOf: (item: DownloadItem) => number
  }
  /** A live broadcast: there is no whole video to improve. */
  live?: boolean
  onConfirm: (destination: DownloadDestination, audioOnly?: boolean, storage?: string, improve?: Improve) => Promise<void>
  onCancel: () => void
}

interface FileTree {
  [series: string]: {
    [season: string]: string[]
  }
}

/** Server-side films folder per source site (mirrors the backend's
 *  ContentSite.films_dirname; every current site inherits the shared default,
 *  so unknown sources fall back to it too). */
const FILMS_DIRNAMES: Record<string, string> = {}
function filmsDirname(source?: string): string {
  return FILMS_DIRNAMES[source ?? ''] ?? 'sestudio_films'
}

function buildTree(items: DownloadItem[]): FileTree {
  const tree: FileTree = {}
  for (const item of items) {
    const season = item.season === 0 ? filmsDirname(item.source) : `Season ${String(item.season).padStart(2, '0')}`
    const group = item.season === 0 ? 'Films' : item.series_name
    if (!tree[group]) tree[group] = {}
    if (!tree[group][season]) tree[group][season] = []
    tree[group][season].push(item.episode_name)
  }
  return tree
}

export default function ConfirmDownloadModal({
  items, outputRoot, existingFiles, destination, audioOption, playing, live, onConfirm, onCancel,
  siteOptions = [], preferredSites = [], preferredHosts = [], onPreferences,
  hostOptions: knownHosts, defaultHosts = DEFAULT_HOST_ORDER, defaultSites = DEFAULT_SITE_ORDER,
}: Props) {
  useModalBack(true, onCancel)
  // Where server downloads land: a storage (SPEC-storage §8.2).
  const storages = useStorages()
  const target = storages.find(s => s.download)
  // Private mode only: a private storage can take this download instead of the target (M2).
  const priv = usePrivateOpen() ? splitPrivate(videoStorages(storages)).priv : []
  const [saveTo, setSaveTo] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [wantedDest, setDest] = useState<DownloadDestination>(destination)
  // Only on a storage nothing can be written to: a new file has to go to this device.
  const onlyDisk = items.every(i => !i.embed_url)
  const readOnly = onlyDisk ? storages.find(s => !writable(s) && items.some(i => i.original?.startsWith(`${s.id}:`))) : undefined
  const dest = readOnly ? 'device' : wantedDest
  const [audioOnly, setAudioOnly] = useState(false)
  const canAudio = !!audioOption && dest === 'server' && items.every(i => i.source === 'youtube')

  // Original or Improved, and what Improved changes: as the player is set until picked.
  const options = useMediaOptions(playing?.url, !!playing?.url, playing?.quality)
  const lists = improvesOf(options)
  const inPlayer = playing ? playerImprove(options, playing.quality, playing.fps) : null
  const [kind, setKind] = useState<'original' | 'improved' | null>(null)
  const [picked, setPicked] = useState<Improve | null>(null)
  // On the server already, its original has nowhere to go.
  const originalHere = !(onlyDisk && dest === 'server')
  const canImprove = !live && !(canAudio && audioOnly)
  const improved = canImprove && (!originalHere || (kind ?? (inPlayer ? 'improved' : 'original')) === 'improved')
  const { fps, height } = picked ?? inPlayer ?? firstImprove(options)
  const improve = useMemo(() => (improved ? { fps, height } : undefined), [improved, fps, height])
  const changes = !improve || improve.fps > 0 || improve.height > 0
  const work = improve && playing && improveTime(options, improve, totalLength(items, playing.secondsOf, playing.seconds || options?.length || 0))

  // What is there already goes by the name of the file about to be made.
  const [madeFiles, setMadeFiles] = useState<{ improve: Improve; names: Set<string> } | null>(null)
  useEffect(() => {
    if (!improve || !changes || dest !== 'server') return
    let current = true
    checkDownloads(items.map(i => ({ ...i, improve }))).then(
      names => { if (current) setMadeFiles({ improve, names: new Set(names) }) },
      () => {}, // the server skips them by itself
    )
    return () => { current = false }
  }, [items, improve, changes, dest])
  const there = (i: DownloadItem) => (improve
    ? dest === 'server' && madeFiles?.improve === improve && madeFiles.names.has(i.episode_name)
    : existingFiles.has(i.episode_name) || (dest === 'server' && !i.embed_url))
  const exists = new Set(items.filter(there).map(i => i.episode_name))
  const tree = buildTree(items)
  // Everything the server can resolve, so an order set here still holds for a
  // title fetched from elsewhere; the hosts these items carry are folded in so
  // nothing on offer is missing from the row.
  const hostOptions = [...new Set([
    ...(knownHosts ?? []),
    ...items.flatMap(i => Object.keys(i.all_providers)),
  ])]
  const episodeCount = items.length
  const filmCount = items.filter(i => i.season === 0).length
  const episodeOnlyCount = episodeCount - filmCount
  const newCount = items.filter(i => !exists.has(i.episode_name)).length
  const skippedCount = episodeCount - newCount
  const seasonCount = Object.values(tree).reduce((n, s) => n + Object.keys(s).length, 0)
  const seriesCount = Object.keys(tree).length

  function summaryLabel(): string {
    const parts: string[] = []
    if (filmCount > 0) parts.push(`${filmCount} film${filmCount !== 1 ? 's' : ''}`)
    if (episodeOnlyCount > 0) parts.push(`${episodeOnlyCount} episode${episodeOnlyCount !== 1 ? 's' : ''}`)
    return parts.join(' + ')
  }

  function downloadLabel(): string {
    const newFilms = items.filter(i => i.season === 0 && !exists.has(i.episode_name)).length
    const newEps = newCount - newFilms
    const parts: string[] = []
    if (newFilms > 0) parts.push(`${newFilms} film${newFilms !== 1 ? 's' : ''}`)
    if (newEps > 0) parts.push(`${newEps} episode${newEps !== 1 ? 's' : ''}`)
    return `Download ${parts.join(' + ')}`
  }

  return (
    <ResponsiveModal
      onClose={onCancel}
      boxClassName="max-w-2xl max-h-[90dvh] sm:max-h-[80dvh] flex flex-col p-0 overflow-hidden"
    >
        {/* Header */}
        <div className="px-6 py-4 border-b border-base-300">
          <h2 className="font-semibold text-lg">Confirm download</h2>
          <p className="text-base-content/60 text-sm mt-0.5">
            {summaryLabel()}
            {episodeOnlyCount > 0 && ` across ${seasonCount} season${seasonCount !== 1 ? 's' : ''}`}
            {seriesCount > 1 && episodeOnlyCount > 0 ? ` in ${seriesCount - (filmCount > 0 ? 1 : 0)} series` : ''}
            {skippedCount > 0 && (
              <span className="ml-2 text-warning">· {skippedCount} already downloaded</span>
            )}
          </p>
        </div>

        {/* One scroll area between the pinned header and footer: a tree that
            scrolled alone got squeezed to a sliver under the chips on phones. */}
        <div className="overflow-y-auto flex-1 min-h-0">
        {/* Destination + output path */}
        <div className="px-6 py-3 bg-base-300 border-b border-base-300 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div role="group" aria-label="Download destination" className="join">
            <button
              onClick={() => setDest('server')}
              disabled={!!readOnly}
              title={readOnly && `${readOnly.label} cannot be written to`}
              aria-pressed={dest === 'server'}
              className={`btn btn-sm join-item ${dest === 'server' ? 'btn-primary' : 'btn-ghost'}`}
            >
              Server
            </button>
            <button
              onClick={() => setDest('device')}
              aria-pressed={dest === 'device'}
              className={`btn btn-sm join-item ${dest === 'device' ? 'btn-primary' : 'btn-ghost'}`}
            >
              This device
            </button>
          </div>
          {dest === 'server' ? (
            <div className="flex items-center gap-2 min-w-0">
              <svg className="w-4 h-4 text-base-content/40 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
              </svg>
              {target ? (
                <span className="text-base-content/60 text-sm truncate min-w-0">
                  {target.label}
                  {target.state === 'offline' && <span className="text-error"> · offline</span>}
                  <span className="font-mono"> · {whereOf(target)}</span>
                </span>
              ) : (
                <span className="text-base-content/60 text-sm font-mono truncate">{outputRoot}</span>
              )}
            </div>
          ) : (
            <span className="text-base-content/60 text-sm">
              Saved by your browser{newCount > 1 ? ` · ${newCount} files, one at a time` : ''}
            </span>
          )}
        </div>

        {dest === 'server' && priv.length > 0 && (
          <div role="radiogroup" aria-label="Save to" className="px-6 py-3 border-b border-base-300 flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-wide text-base-content/40">Save to</span>
            {[...(target ? [target] : []), ...priv].map((s, i) => (
              <div key={s.id} className="contents">
                {i === (target ? 1 : 0) && <UnlockedLabel />}
                <button
                  type="button"
                  role="radio"
                  aria-checked={(s.private ? s.id : '') === saveTo}
                  onClick={() => setSaveTo(s.private ? s.id : '')}
                  className={`flex items-center gap-2.5 text-left rounded-box border px-3 py-2 transition-colors ${
                    (s.private ? s.id : '') === saveTo ? 'border-primary bg-primary/10' : 'border-base-300 hover:border-primary/50'
                  }`}
                >
                  <StorageGlyph storage={s} className="w-4 h-4" />
                  <span className="min-w-0 flex-1 text-sm truncate">{s.label}<span className="font-mono text-xs text-base-content/50"> · {whereOf(s)}</span></span>
                </button>
              </div>
            ))}
          </div>
        )}

        {canAudio && (
          <div className="px-6 py-3 border-b border-base-300 flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wide text-base-content/40">Quality</span>
            <div role="group" aria-label="Quality" className="join">
              <button onClick={() => setAudioOnly(false)} aria-pressed={!audioOnly} className={`btn btn-sm join-item ${!audioOnly ? 'btn-primary' : 'btn-ghost'}`}>
                Video
              </button>
              <button onClick={() => setAudioOnly(true)} aria-pressed={audioOnly} className={`btn btn-sm join-item ${audioOnly ? 'btn-primary' : 'btn-ghost'}`}>
                Audio only
              </button>
            </div>
            {audioOnly && <span className="text-xs text-base-content/50">Saved as a music track</span>}
          </div>
        )}

        {canImprove && (
          <div className="px-6 py-3.5 border-b border-base-300">
            <div role="radiogroup" aria-label="Version" className="grid grid-cols-2 gap-2">
              {([
                ['original', 'Original', originalHere ? 'As it is' : 'Already on the server'],
                ['improved', 'Improved', fps ? 'A new, smoother file' : 'A new, smaller file'],
              ] as const).map(([id, name, line]) => {
                const on = (id === 'improved') === improved, off = id === 'original' && !originalHere
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={off}
                    onClick={() => setKind(id)}
                    className={`rounded-box border px-3 py-2.5 text-left transition-colors ${on ? 'border-primary bg-primary/10' : `border-base-300 ${off ? 'opacity-60' : 'hover:border-primary/50'}`}`}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-semibold">{name}{id === 'improved' && lists.rates.length > 0 && <AiBadge />}</span>
                    <span className="block text-xs text-base-content/75">{line}</span>
                  </button>
                )
              })}
            </div>
            {improve && (
              <>
                <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2">
                  <div className={`grid gap-x-2 gap-y-1.5 text-xs text-base-content/75 ${lists.rates.length ? 'grid-cols-[minmax(0,1.6fr)_minmax(0,6fr)]' : ''}`}>
                    <span className="flex h-4 items-center whitespace-nowrap">Frame rate</span>
                    {lists.rates.length > 0 && <span className="flex h-4 items-center gap-1.5"><AiBadge /> Smoother, drawn by AI</span>}
                    <Segments
                      label="Frame rate"
                      className="bg-base-200"
                      choices={[{
                        id: 'own', text: lists.fps ? String(Math.round(lists.fps)) : 'Own', name: lists.fps ? `${Math.round(lists.fps)} fps, its own` : 'Its own',
                        on: !fps, pick: () => setPicked({ fps: 0, height }),
                      }]}
                    />
                    {lists.rates.length > 0 && (
                      <Segments
                        label="Frame rate, drawn by AI"
                        className="bg-base-200"
                        choices={lists.rates.map(r => ({ id: String(r), text: String(r), name: `${r} fps`, on: r === fps, pick: () => setPicked({ fps: r, height }) }))}
                      />
                    )}
                  </div>
                  {lists.heights.length > 0 && (
                    <div className="grid content-start gap-y-1.5 text-xs text-base-content/75">
                      <span className="flex h-4 items-center">Resolution</span>
                      <Segments
                        label="Resolution"
                        className="bg-base-200"
                        choices={[
                          ...[...lists.heights].reverse().map(h => ({ id: String(h), text: `${h}p`, on: h === height, pick: () => setPicked({ fps, height: h }) })),
                          { id: 'source', text: 'Source', name: lists.best ? `Source, ${lists.best}p` : undefined, on: !height, pick: () => setPicked({ fps, height: 0 }) },
                        ]}
                      />
                    </div>
                  )}
                </div>
                <p className="mt-3 text-[13px] text-base-content/85" aria-live="polite">
                  {!changes ? 'Pick a frame rate or a resolution: this is the original.' : (
                    <>
                      {work ? `${work < 30 ? 'Under a minute' : `About ${workTime(work)}`}${items.length > 1 ? ` for ${summaryLabel()}, one at a time` : ''}.` : 'Time shown once it starts.'}
                      {' '}It pauses while someone is watching.
                      {dest === 'server' && ` Your original${items.length > 1 ? 's are' : ' is'} kept.`}
                    </>
                  )}
                </p>
                {!lists.rates.length && options && <p className="mt-1 text-xs text-base-content/75">{choicesOf(options, playing?.quality, 0).noAi}</p>}
              </>
            )}
          </div>
        )}

        {/* Preference: click a chip to rank it, click a ranked one to unrank.
            Ranked entries are tried first, unranked ones stay as fallback, so
            an order can change what is used but never what is possible. */}
        {onPreferences && !onlyDisk && (hostOptions.length > 1 || siteOptions.length > 1) && (
          <div className="px-6 py-3 border-b border-base-300 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-wide text-base-content/40">
                Download from
              </span>
              <button
                onClick={() =>
                  onPreferences({
                    preferred_sites: defaultSites,
                    preferred_hosts: defaultHosts,
                  })
                }
                className="btn btn-ghost btn-xs ml-auto"
              >
                Reset order
              </button>
            </div>
            <p className="text-xs text-base-content/50 leading-snug">
              Click a chip to add it to the order — first click is choice 1, next
              is choice 2, and so on; click a numbered chip to take it out.
              Downloads try your order from the top and fall back to the next
              one when a site or host fails, so ranking changes what is used
              first, never what is possible. Unnumbered chips are still tried,
              after the numbered ones.
            </p>

            {siteOptions.length > 1 && (
              <RankRow
                label="Site"
                options={siteOptions.map(s => ({ value: s.id, label: s.label }))}
                order={preferredSites}
                onChange={order => onPreferences({ preferred_sites: order })}
              />
            )}
            {hostOptions.length > 1 && (
              <RankRow
                label="Host"
                options={hostOptions.map(h => ({ value: h, label: h }))}
                order={preferredHosts}
                onChange={order => onPreferences({ preferred_hosts: order })}
              />
            )}
          </div>
        )}

        {/* File tree */}
        <div className="px-6 py-4 space-y-4">
          {Object.entries(tree).map(([series, seasons]) => (
            <div key={series}>
              <div className="flex items-center gap-2 mb-1">
                <svg className="w-4 h-4 text-primary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                </svg>
                <span className="text-sm font-medium">{series}</span>
              </div>

              {Object.entries(seasons).map(([season, files]) => (
                <div key={season} className="ml-5 mb-2">
                  <div className="flex items-center gap-2 mb-1">
                    <svg className="w-4 h-4 text-base-content/40 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
                    </svg>
                    <span className="text-base-content/80 text-sm">{season}</span>
                    <span className="text-base-content/40 text-xs">{files.length} file{files.length !== 1 ? 's' : ''}</span>
                  </div>

                  <div className="ml-5 space-y-0.5">
                    {files.map(f => {
                      const isThere = exists.has(f)
                      return (
                        <div key={f} className="flex items-center gap-2">
                          <svg className={`w-3.5 h-3.5 shrink-0 ${isThere ? 'text-warning' : 'text-base-content/30'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                          </svg>
                          <span className={`text-xs font-mono truncate ${isThere ? 'line-through text-base-content/30' : 'text-base-content/60'}`}>
                            {improve ? improvedName(f, improve) : f}
                          </span>
                          {isThere && (
                            <span className="badge badge-warning badge-xs shrink-0">exists</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-base-300">
          <button onClick={onCancel} className="btn btn-ghost btn-sm">
            Cancel
          </button>
          <button
            onClick={async () => { setConfirming(true); try { await onConfirm(dest, canAudio && audioOnly, saveTo || undefined, improve) } finally { setConfirming(false) } }}
            disabled={newCount === 0 || !changes || confirming}
            className="btn btn-primary btn-sm"
          >
            {confirming ? (dest === 'device' ? 'Starting…' : 'Queuing…') : downloadLabel()}
          </button>
        </div>
    </ResponsiveModal>
  )
}
