import { useState } from 'react'
import { whereOf } from '../storageChoice'
import type { DownloadDestination, DownloadItem } from '../api'
import { improvedName } from '../improve'
import { useDownloadChoices, useMadeAlready, type Make } from '../useDownloadChoices'
import { useModalBack } from '../useModalBack'
import ResponsiveModal from './ResponsiveModal'
import AiBadge from './AiBadge'
import ImproveChoices from './download/ImproveChoices'
import PrepareChoices from './download/PrepareChoices'
import SaveTo from './download/SaveTo'
import SourceOrder, { type SourceOrderProps } from './download/SourceOrder'

interface Props extends SourceOrderProps {
  items: DownloadItem[]
  outputRoot: string
  existingFiles: Set<string>
  /** Default destination from settings. */
  destination: DownloadDestination
  onConfirm: (destination: DownloadDestination, storage: string | undefined, make: Make | null) => Promise<void>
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

/** Search's "Download all": every title picked there, before it is queued. */
export default function ConfirmDownloadModal({
  items, outputRoot, existingFiles, destination, onConfirm, onCancel, hostOptions: knownHosts, ...order
}: Props) {
  useModalBack(true, onCancel)
  const [confirming, setConfirming] = useState(false)
  const choices = useDownloadChoices({ destination, itemsFor: () => items })
  const { target, dest, setDest, readOnly, saveTo, canImprove, originalHere, improve, canPrepare, prepare, make, setKind, lists, onlyDisk, changes } = choices

  // What is there already goes by the name of the file about to be made.
  const made = useMadeAlready(items, make, !!make && changes && dest === 'server')
  const there = (i: DownloadItem) => (make
    ? !!made?.has(i.episode_name)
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
    return `${prepare ? 'Prepare' : 'Download'} ${parts.join(' + ')}`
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
              <span className="ml-2 text-warning">· {skippedCount} already {prepare ? 'prepared' : 'downloaded'}</span>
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

        {dest === 'server' && choices.priv.length > 0 && (
          <div className="px-6 py-3 border-b border-base-300"><SaveTo choices={choices} /></div>
        )}

        {canImprove && (
          <div className="px-6 py-3.5 border-b border-base-300">
            <div role="radiogroup" aria-label="Version" className={`grid gap-2 ${canPrepare ? 'sm:grid-cols-3' : 'grid-cols-2'}`}>
              {([
                ['original', 'Original', originalHere ? 'As it is' : 'Already on the server'],
                ['improved', 'Improved', improve?.speed ? 'A new, slower file' : improve?.fps ? 'A new, smoother file' : 'A new, smaller file'],
                ...(canPrepare ? [['prepare', 'Prepare', 'Dubs and subtitles made ahead'] as const] : []),
              ] as const).map(([id, name, line]) => {
                const on = id === (prepare ? 'prepare' : improve ? 'improved' : 'original'), off = id === 'original' && !originalHere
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
                    <span className="flex items-center gap-1.5 text-sm font-semibold">{name}{(id === 'prepare' || (id === 'improved' && lists.rates.length > 0)) && <AiBadge />}</span>
                    <span className="block text-xs text-base-content/75">{line}</span>
                  </button>
                )
              })}
            </div>
            {improve && <div className="mt-3"><ImproveChoices choices={choices} what={summaryLabel()} className="sm:grid-cols-2" /></div>}
            {prepare && <div className="mt-3"><PrepareChoices choices={choices} /></div>}
          </div>
        )}

        {!onlyDisk && hostOptions.length > 1 && (
          <div className="px-6 py-3 border-b border-base-300 flex flex-col gap-2">
            <span className="text-xs text-base-content/75">Download from</span>
            <SourceOrder {...order} hostOptions={hostOptions} />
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
                            <span className="badge badge-warning badge-xs shrink-0">{prepare ? 'prepared' : 'exists'}</span>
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
            onClick={async () => { setConfirming(true); try { await onConfirm(dest, saveTo || undefined, make) } finally { setConfirming(false) } }}
            disabled={newCount === 0 || !changes || confirming}
            className="btn btn-primary btn-sm"
          >
            {confirming ? (dest === 'device' ? 'Starting…' : 'Queuing…') : downloadLabel()}
          </button>
        </div>
    </ResponsiveModal>
  )
}
