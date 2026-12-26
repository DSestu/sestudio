import { useMemo, useState, type ReactNode } from 'react'
import { downloadedThumbUrl, jobFileUrl, transfersApi, type DownloadJob, type OnConflict, type TransferJob } from '../../../api'
import { clearDeviceDownloads, parseSize, useDeviceDownloads } from '../../../deviceDownloads'
import { fmtSize, useDownloadedLibrary } from '../../../downloadedLibrary'
import { improveStep } from '../../../improve'
import { etaOf, inOrder, isLive, nameOfJob, transferLeft } from '../../../mediaDownloads'
import { nameOfFile } from '../../../mediaFiles'
import { count, itemsOf, type Copy } from '../../../mediaItems'
import { sinceLabel, useStorages } from '../../../storageChoice'
import { refreshTransfers, useTransfers } from '../../../transfers'
import type { DownloadJobsApi } from '../../../useDownloadJobs'
import EmptyState from '../../EmptyState'
import { Poster } from '../../MediaCard'

/** Downloads, copies and moves in one list (docs/SPEC-media.md §7): what is under way
 *  first, each with the one thing to do about it. */
export default function Downloads({ downloads, bar, onPlay, onSearch }: {
  downloads: DownloadJobsApi
  /** A phone's button for the other lists. */
  bar: ReactNode
  onPlay: (copy: Copy) => void
  onSearch: () => void
}) {
  const { jobs } = downloads
  const device = useDeviceDownloads()
  const transfers = useTransfers()
  const storages = useStorages()
  const library = useDownloadedLibrary()
  const known = useMemo(
    () => new Map(itemsOf(library).flatMap(item => item.episodes.flatMap(e => e.copies.map(copy => [copy.file.path, { item, copy }] as const)))),
    [library])

  const anyFinished = jobs.some(j => !isLive(j)) || transfers.some(t => !isLive(t)) || device.some(d => d.status !== 'resolving')
  const clear = () => {
    downloads.clear()
    clearDeviceDownloads()
    void Promise.allSettled(transfers.filter(t => !isLive(t)).map(t => transfersApi.control(t.id, 'clear'))).then(refreshTransfers)
  }

  const download = (job: DownloadJob) => {
    const found = job.file ? known.get(job.file) : undefined
    const label = storages.find(s => job.file?.startsWith(`${s.id}:`))?.label ?? storages.find(s => s.id === 'local')?.label
    const lang = job.lang?.toUpperCase()
    const live = isLive(job)
    const to = job.to_device ? 'to this device' : label && `to ${label}`
    const step = improveStep(job)
    const text = job.status === 'failed' ? job.error || 'It failed'
      : job.status === 'skipped' ? 'Already here'
        : job.status === 'cancelled' ? 'Cancelled'
          : live ? [lang, step ?? (job.status === 'queued' ? 'Waiting' : job.phase === 'processing' ? 'Converting' : job.phase === 'retrying' ? job.detail || 'Trying another host' : to)]
            : [lang, (found || job.total_size) && fmtSize(found?.copy.file.size ?? parseSize(job.total_size)), sinceLabel(job.finished_at), !found && job.detail]
    return (
      <JobRow
        key={job.id}
        name={found ? nameOfFile(found.copy, found.item, true) : nameOfJob(job)}
        poster={found?.item.poster || job.poster_url || (found && downloadedThumbUrl(found.copy.file.path))}
        text={typeof text === 'string' ? text : text.filter(Boolean).join(' · ')}
        tone={job.status === 'failed' ? 'text-error' : undefined}
        title={[job.provider, job.total_size, job.speed].filter(Boolean).join(' · ')}
        progress={job.status === 'downloading' ? job.progress : undefined}
        left={step ? '' : etaOf(job.eta)}
        onCancel={live ? () => downloads.cancel(job.id) : undefined}
        actions={act => (
          <>
            {job.to_device && job.status === 'done' && <a href={jobFileUrl(job.id)} download={job.episode_name} className={BUTTON}><Icon d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14" /> Save file</a>}
            {(job.status === 'failed' || job.status === 'cancelled') && (
              <button type="button" onClick={() => act(() => downloads.retry(job.id))} className={BUTTON}><Icon d="M20 5v5h-5M19.5 10A8 8 0 1020 14" /> Retry</button>
            )}
            {found && !live && <PlayButton onClick={() => onPlay(found.copy)} />}
          </>
        )}
      />
    )
  }

  const transfer = (job: TransferJob) => {
    const live = isLive(job)
    const about = job.items.map(i => known.get(i.source) ?? known.get(job.to === 'local' ? i.dest : `${job.to}:${i.dest}`)).find(Boolean)
    const skipped = job.items.filter(i => i.status === 'skipped')
    const failed = job.items.filter(i => i.status === 'failed')
    const verb = job.mode === 'copy' ? 'copied' : 'moved'
    const done = `${job.counts.done} of ${count(job.items.length, 'file')} ${verb}`
    const control = (action: Parameters<typeof transfersApi.control>[1]) => async () => { await transfersApi.control(job.id, action); await refreshTransfers() }
    // The skipped files again, under the rule picked now; this row then goes.
    const redo = (rule: OnConflict) => async () => {
      await transfersApi.start({
        files: skipped.map(i => i.source), dests: skipped.map(i => i.dest), to: job.to, mode: job.mode, on_conflict: rule, label: job.label,
      })
      await control('clear')()
    }
    const text = job.status === 'queued' ? 'Waiting for the copy before it'
      : job.status === 'paused' ? (job.waiting ? `Paused, waiting for ${job.waiting}. It goes on by itself` : 'Paused')
        : live ? `${job.mode === 'copy' ? 'Copying' : 'Moving'} ${count(job.items.length, 'file')} to ${job.to_label}`
          : job.status === 'cancelled' ? `Cancelled · ${done}`
            : failed.length ? `${count(failed.length, 'file')} failed: ${failed[0].error} · ${done}`
              : skipped.length ? `${count(skipped.length, 'file')} already there · ${done}`
                : `${verb === 'copied' ? 'Copied' : 'Moved'} ${count(job.counts.done, 'file')} to ${job.to_label} · ${fmtSize(job.total_bytes)} · ${sinceLabel(job.finished)}`
    return (
      <JobRow
        key={job.id}
        name={job.label}
        poster={about && (about.item.poster || downloadedThumbUrl(about.copy.file.path))}
        text={text}
        tone={!live && failed.length ? 'text-error' : job.waiting || (!live && skipped.length) ? 'text-warning' : undefined}
        progress={job.status === 'running' || job.status === 'paused' ? (job.total_bytes ? (job.done_bytes / job.total_bytes) * 100 : 0) : undefined}
        left={[`${fmtSize(job.done_bytes)} of ${fmtSize(job.total_bytes)}`, job.status === 'running' && transferLeft(job)].filter(Boolean).join(' · ')}
        onCancel={live ? () => void control('cancel')() : undefined}
        actions={act => (
          <>
            {job.status === 'running' && <button type="button" onClick={() => act(control('pause'))} className={BUTTON}>Pause</button>}
            {job.status === 'paused' && <button type="button" onClick={() => act(control('resume'))} className={BUTTON}>Resume</button>}
            {!live && skipped.length > 0 && (
              <>
                <button type="button" onClick={() => act(redo('replace'))} className={BUTTON}>Replace them</button>
                <button type="button" onClick={() => act(redo('keep_both'))} className={BUTTON}>Keep both</button>
              </>
            )}
          </>
        )}
      />
    )
  }

  const rows = inOrder(
    [
      ...device.map(d => ({ status: d.status === 'resolving' ? 'queued' : d.status === 'saving' ? 'done' : 'failed', at: 0, row: () => (
        <JobRow
          key={d.id}
          name={d.name.replace(/\.mp4$/i, '')}
          text={d.error || (d.status === 'resolving' ? 'Looking for the file' : 'Your browser is saving it: see its downloads')}
          tone={d.error ? 'text-error' : undefined}
        />
      ) })),
      ...transfers.map(t => ({ status: t.status, at: t.finished, row: () => transfer(t) })),
      ...jobs.map(j => ({ status: j.status, at: j.finished_at ?? 0, row: () => download(j) })),
    ],
    r => r.at)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center gap-2">
        <h2 className="max-xl:sr-only text-lg font-semibold tracking-tight">Downloads and copies</h2>
        {bar}
        {anyFinished && <button type="button" onClick={clear} className="ml-auto btn xl:btn-ghost h-11 xl:h-10 font-normal">Clear finished</button>}
      </div>
      {rows.length
        ? <ul aria-label="Downloads and copies" className="border-t border-base-content/10">{rows.map(r => r.row())}</ul>
        : (
          <EmptyState
            title="Nothing is downloading"
            message="Choose Download on a season or an episode, or Copy to… on a file: how far it is shows here."
            action={{ label: 'Search', onClick: onSearch }}
          />
        )}
    </div>
  )
}

const BUTTON = 'btn h-10 max-sm:h-11 gap-2 font-normal'

const Icon = ({ d }: { d: string }) => (
  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)

function PlayButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={BUTTON}>
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg> Play
    </button>
  )
}

function JobRow({ name, poster, text, tone = 'text-base-content/60', title, progress, left, onCancel, actions }: {
  name: string
  poster?: string
  text: string
  tone?: string
  /** What few need: the host, the speed. */
  title?: string
  /** 0 to 100 while there is something to measure. */
  progress?: number
  left?: string
  onCancel?: () => void
  /** The buttons; *act* runs one and shows why it could not. */
  actions?: (act: (fn: () => Promise<unknown>) => void) => ReactNode
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const act = (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError('')
    fn().catch((e: Error) => setError(e.message)).finally(() => setBusy(false))
  }
  return (
    <li title={title || undefined} aria-busy={busy} className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 border-b border-base-content/10 py-2.5">
      <span className="flex h-11 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-base-300">
        {poster && <Poster url={poster} className="h-full w-full" />}
      </span>
      <div className="min-w-0 flex-[1_1_8.5rem]">
        <p className="truncate text-sm font-medium">{name}</p>
        <p role={error ? 'alert' : undefined} className={`text-xs break-words ${error ? 'text-error' : tone}`}>{error || text}</p>
        {progress !== undefined && (
          <div className="mt-1.5 flex items-center gap-2.5 text-xs text-base-content/60 tabular-nums">
            <progress className="progress progress-primary h-1.5 min-w-0 flex-1" value={progress} max="100" aria-label={`${name}, how far it is`} />
            <span className="shrink-0">{Math.floor(progress)}%{left && <span className="max-sm:hidden"> · {left}</span>}</span>
          </div>
        )}
      </div>
      {onCancel && (
        <button type="button" onClick={onCancel} aria-label={`Cancel ${name}`} title="Cancel" className="order-last btn btn-ghost btn-square size-10 max-sm:size-11"><Icon d="M6 6l12 12M18 6L6 18" /></button>
      )}
      <div className={`flex gap-2 empty:hidden ${busy ? 'opacity-50' : ''}`}>{actions?.(act)}</div>
    </li>
  )
}
