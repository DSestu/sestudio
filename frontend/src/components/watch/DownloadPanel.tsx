import { useRef, useState, type ReactNode } from 'react'
import { postDownloads, type DownloadDestination, type DownloadJob } from '../../api'
import { downloadToDevice } from '../../deviceDownloads'
import { DEFAULT_SITE_ORDER } from '../../downloadPrefs'
import { makes, pickWords, QUICK, quickOf, resolvePick, type Pick, type Playing, type Run, type TrackEpisode, type TrackSeason } from '../../downloadPicks'
import { privateOpenNow } from '../../privateMode'
import { withStorage } from '../../privateLists'
import { whereOf } from '../../storageChoice'
import { useDownloadChoices, useMadeAlready, type OnScreen } from '../../useDownloadChoices'
import AiBadge from '../AiBadge'
import ImproveChoices from '../download/ImproveChoices'
import PrepareChoices from '../download/PrepareChoices'
import SaveTo from '../download/SaveTo'
import SourceOrder, { type SourceOrderProps } from '../download/SourceOrder'
import EpisodeTracks from './EpisodeTracks'

const ICONS = {
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  check: 'M5 13l4 4L19 7',
  stop: 'M7 7h10v10H7z',
  server: 'M3 5h18v11H3zM9 20h6M12 16v4',
  device: 'M8 3h8v18H8zM11 18h2',
  order: 'M4 7h10M4 12h7M4 17h4M18 5v14M15 16l3 3 3-3',
  back: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  close: 'M18 6 6 18M6 6l12 12',
}
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
)

/** One of a few, side by side. */
function Switch({ label, choices }: {
  label: string
  choices: { id: string; text: ReactNode; on: boolean; pick: () => void; off?: string; title?: string }[]
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-[3px] rounded-[13px] bg-black/30 p-[3px]">
      {choices.map(c => (
        <button
          key={c.id}
          type="button"
          aria-pressed={c.on}
          disabled={!!c.off}
          title={c.off || c.title}
          onClick={c.pick}
          className={`flex h-9.5 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-1 text-[13.5px] transition-colors duration-120 max-lg:h-11 ${
            c.on ? 'bg-primary/25 font-semibold text-[oklch(86%_.1_230)]' : c.off ? 'text-base-content/45' : 'text-base-content/85 hover:bg-white/6'
          }`}
        >
          {c.text}
        </button>
      ))}
    </div>
  )
}

/**
 * What to download of the title on screen, where to, and as what
 * (docs/SPEC-download-tracks.md). Laid out for its popover on desktop and its
 * sheet on a phone.
 */
export default function DownloadPanel({
  wide, onClose, seasonsNow, playing, single, noun, lang, pick, onPick, onRetrySeason,
  destination, onScreen, live, order, jobs, run, onStarted, onStop,
}: {
  wide: boolean
  onClose: () => void
  /** A film or a video is one season of one. */
  seasonsNow: () => TrackSeason[]
  playing: Playing
  /** A film or a video, by its name: nothing to pick from. */
  single?: string
  /** What one is called: "episode", or "video". */
  noun: string
  /** The language on screen, to be sure of what is downloaded. */
  lang: string
  pick: Pick
  onPick: (pick: Pick) => void
  onRetrySeason: (season: number) => void
  destination: DownloadDestination
  onScreen: OnScreen
  live?: boolean
  order: SourceOrderProps
  jobs: DownloadJob[]
  /** This title's downloads under way, or the last ones. */
  run: Run | null
  onStarted: () => void
  onStop: (ids: string[]) => void
}) {
  const [ranking, setRanking] = useState(false)
  const [busy, setBusy] = useState(false)
  /** Queued, but not in the list of downloads yet. */
  const [sent, setSent] = useState<string[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const improving = useRef<HTMLDivElement>(null)

  const seasons = seasonsNow()
  const every = seasons.flatMap(s => s.episodes)
  const jobOf = (e: TrackEpisode) => (e.item ? run?.active.find(j => makes(j, e.item!)) : undefined)
  const progressOf = (e: TrackEpisode) => {
    const job = jobOf(e)
    return job ? job.progress / 100 : null
  }
  const picksFor = (skip: (e: TrackEpisode) => boolean) => {
    const keys = resolvePick(pick, seasons, playing, skip)
    return every.filter(e => keys.has(e.key) && !jobOf(e))
  }
  const choices = useDownloadChoices({
    destination, playing: onScreen, live, audio: true,
    itemsFor: copies => picksFor(e => !!jobOf(e) || (!copies && e.onDisk)).map(e => e.item!),
  })
  const { items, target, dest, setDest, readOnly, saveTo, canAudio, audioOnly, setAudioOnly, canImprove, originalHere, improve, canPrepare, prepare, make, setKind, changes, onlyDisk } = choices

  // What the server would skip, by the file about to be made: asked for every
  // episode once, not for each change of what is picked. A private storage is its own.
  const toServer = dest === 'server' && !saveTo
  const made = useMadeAlready(every.flatMap(e => e.item ?? []), make, toServer && changes)
  const there = (e: TrackEpisode) => toServer && !audioOnly && (made ? made.has(e.item?.episode_name ?? '') : !make && e.onDisk)
  const skip = (e: TrackEpisode) => !!jobOf(e) || there(e) || (toServer && !make && e.onDisk)

  const chosen = picksFor(skip)
  const picked = new Set(chosen.map(e => e.key))
  const todo = chosen.filter(e => !there(e))
  const words = single ? { title: single, count: '' } : pickWords(picked, seasons, noun)
  const sub = [words.count, chosen.length > todo.length && todo.length > 0 && `${chosen.length - todo.length} ${prepare ? 'prepared' : 'on disk'} already`, picked.size > 0 && lang].filter(Boolean).join(' · ')
  const loading = pick === 'all' && seasons.some(s => s.status === 'loading')

  const quicks = QUICK.filter(q => (q === 'season' ? seasons.length > 1 : q === 'all' || playing.number !== null))
  const lit = quickOf(pick, picked, QUICK, seasons, playing, skip)
  const change = (next: Pick) => { onPick(next); setProblem(null); setNote(null); setSent([]) }
  const season = seasons.find(s => s.season === playing.season)

  const start = async () => {
    setBusy(true)
    setProblem(null)
    setNote(null)
    const wanted = todo.map(e => e.item!)
    // What was refused stays picked: one more press tries it again.
    let refused: string[] = []
    try {
      if (dest === 'device' && !make) {
        void downloadToDevice(wanted).then(queued => { if (queued) onStarted() })
        setNote('Your browser saves it as it arrives.')
      } else {
        const queued = await postDownloads(withStorage(wanted, saveTo || undefined, privateOpenNow()).map(i => ({
          ...i,
          ...(make && { ...make, to_device: dest === 'device' }),
          // yt-dlp picks the audio container, so the name loses its .mp4.
          ...(audioOnly && { audio_only: true, episode_name: i.episode_name.replace(/\.mp4$/, '') }),
        })))
        const failed = queued.filter(j => j.error)
        refused = failed.map(j => j.episode_name)
        if (failed.length) setProblem(`${failed.length > 1 ? `${failed.length} didn't start. ` : ''}${failed[0].episode_name}: ${failed[0].error}`)
        setSent(queued.flatMap(j => (j.id ? [j.id] : [])))
        onStarted()
      }
      onPick(new Set(todo.filter(e => refused.includes(e.item!.episode_name)).map(e => e.key)))
    } catch {
      setProblem("The server didn't take it. Try again.")
    } finally {
      setBusy(false)
    }
  }
  const stop = () => {
    // What is not done is picked again, to go on from there.
    onPick(new Set([...picked, ...every.filter(jobOf).map(e => e.key)]))
    onStop(run!.active.map(j => j.id))
  }

  const waiting = busy || (sent.length > 0 && !sent.some(id => jobs.some(j => j.id === id)))
  const running = !todo.length && !waiting && run?.active.length ? run : null
  const ended = !picked.size && !running && !waiting && run?.done ? run : null
  // With nothing picked, the headline is about the run.
  const going = new Set(every.filter(jobOf).map(e => e.key))
  const headline = running && !picked.size
    ? { title: single ?? (going.size ? pickWords(going, seasons, noun).title : 'Other episodes'), sub: run!.active.every(j => j.prepare?.length) ? 'Preparing with AI' : 'Downloading' }
    : ended ? { title: single ?? 'Downloaded', sub: single ? '' : 'Pick more to go on' }
      : { title: words.title, sub }
  const many = (n: number) => (single ? '' : ` ${n} ${noun}${n === 1 ? '' : 's'}`)
  const label = waiting ? <><span className="loading loading-spinner loading-sm" />{busy ? 'Finding the best source…' : 'Starting…'}</>
    : running ? <><Icon name="stop" />Stop{single ? ` · ${Math.floor(running.progress * 100)}%` : ` · ${running.done} of ${running.total} done`}</>
      : ended ? <><Icon name="check" />{single ? 'On disk' : `${ended.done} on disk`}</>
        : loading ? <><span className="loading loading-spinner loading-sm" />Reading every season…</>
          : !picked.size ? words.count
            : !todo.length ? <><Icon name="check" />Already {prepare ? 'prepared' : 'on disk'}</>
              : <><Icon name="download" />{prepare ? 'Prepare' : 'Download'}{many(todo.length)}</>

  const hosts = [...new Set([...(order.hostOptions ?? []), ...items.flatMap(i => Object.keys(i.all_providers))])]
  const canRank = !onlyDisk && (hosts.length > 1 || (order.siteOptions?.length ?? 0) > 1)
  const ranked = order.preferredSites?.join() !== (order.defaultSites ?? DEFAULT_SITE_ORDER).join()
  const orderName = ranked ? 'Your order' : 'Best source first'
  const close = !wide && (
    <button type="button" onClick={onClose} aria-label="Close" className="btn btn-ghost btn-square size-11 -mr-2 -my-1">
      <Icon name="close" />
    </button>
  )

  if (ranking) {
    return (
      <div className="flex min-h-0 flex-col gap-3">
        <div className="flex items-center justify-between">
          <button type="button" autoFocus onClick={() => setRanking(false)} className="btn btn-ghost -ml-2 gap-1.5 px-2 text-[17px] font-semibold tracking-tight max-lg:h-11">
            <Icon name="back" />Source order
          </button>
          {close}
        </div>
        <div className="min-h-0 overflow-y-auto"><SourceOrder {...order} hostOptions={hosts} /></div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-col gap-3.5">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col lg:flex-row lg:items-baseline lg:justify-between lg:gap-3" aria-live="polite">
          <b className="truncate text-[19px] leading-tight font-semibold tracking-tight">{headline.title}</b>
          <span className="shrink-0 text-[13px] text-base-content/75">{headline.sub}</span>
        </div>
        {close}
      </div>
      <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto overscroll-contain">
        {!single && every.length > 1 && (
          <>
            <Switch
              label="Quick picks"
              choices={quicks.map(q => ({
                id: q, on: lit === q || (q === 'all' && lit === 'season' && seasons.length === 1), pick: () => change(q),
                text: { one: 'This one', from: 'From here', season: season?.name ?? 'Season', all: 'All' }[q],
              }))}
            />
            <EpisodeTracks seasons={seasons} picked={picked} onPick={change} playing={playing} wide={wide} skip={skip} progressOf={progressOf} onRetry={onRetrySeason} />
          </>
        )}
        <div className={`grid gap-2 lg:gap-2.5 ${(canImprove || canAudio) && !canPrepare ? 'lg:grid-cols-2' : ''}`}>
          <Switch
            label="Where to"
            choices={[
              { id: 'server', text: <><Icon name="server" />Server</>, on: dest === 'server', pick: () => setDest('server'), off: readOnly && `${readOnly.label} cannot be written to`, title: target && `${target.label} · ${whereOf(target)}` },
              { id: 'device', text: <><Icon name="device" />This device</>, on: dest === 'device', pick: () => setDest('device'), title: 'Saved by your browser' },
            ]}
          />
          {canImprove && (
            <Switch
              label="Version"
              choices={[
                { id: 'original', text: 'Original', on: !make, pick: () => setKind('original'), off: originalHere ? undefined : 'Already on the server' },
                { id: 'improved', text: <>Improved<AiBadge /></>, on: !!improve, pick: () => { setKind('improved'); requestAnimationFrame(() => improving.current?.scrollIntoView({ block: 'nearest' })) }, title: 'A new file: smoother, or smaller' },
                ...(canPrepare ? [{ id: 'prepare', text: <>Prepare<AiBadge /></>, on: !!prepare, pick: () => { setKind('prepare'); requestAnimationFrame(() => improving.current?.scrollIntoView({ block: 'nearest' })) }, title: 'Dubs and subtitles made ahead' }] : []),
              ]}
            />
          )}
          {canAudio && (
            <Switch
              label="Keep"
              choices={[
                { id: 'video', text: 'Video', on: !audioOnly, pick: () => setAudioOnly(false) },
                { id: 'audio', text: 'Audio only', on: audioOnly, pick: () => setAudioOnly(true), title: 'Saved as a music track' },
              ]}
            />
          )}
        </div>
        {improve && <div ref={improving} className="flex shrink-0 flex-col gap-3.5"><ImproveChoices choices={choices} what={many(items.length).trim() || 'it'} /></div>}
        {prepare && <div ref={improving} className="shrink-0"><PrepareChoices choices={choices} /></div>}
        <SaveTo choices={choices} />
        {dest === 'server' && !saveTo && target?.state === 'offline' && (
          <p className="text-[13px] text-warning">{target.label} is offline: the server can&apos;t save there now.</p>
        )}
      </div>
      {problem && <p role="alert" className="text-[13px] text-error">{problem}</p>}
      {!problem && run && !run.active.length && run.failed > 0 && !picked.size && (
        <p role="status" className="text-[13px] text-warning">{run.failed} didn&apos;t download. Media says why.</p>
      )}
      {note && <p role="status" className="text-[13px] text-base-content/75">{note}</p>}
      <div className="flex shrink-0 flex-col gap-1 lg:flex-row lg:items-center lg:gap-3">
        {canRank && (
          <button
            type="button"
            onClick={() => setRanking(true)}
            title="The order sites and hosts are tried in"
            className="flex h-11 items-center gap-1.5 rounded-lg px-1.5 text-[13px] whitespace-nowrap text-base-content/75 transition-colors hover:text-base-content max-lg:justify-between lg:h-12"
          >
            {wide ? <><Icon name="order" />{orderName}</> : <><span className="text-sm text-base-content">Source order</span><span className="flex items-center gap-1">{orderName}<Icon name="next" /></span></>}
          </button>
        )}
        <button
          type="button"
          onClick={running ? stop : () => void start()}
          disabled={!running && (waiting || !todo.length || !changes || loading)}
          className={`relative flex h-12 items-center justify-center overflow-hidden rounded-[13px] px-4 text-[15px] font-semibold tabular-nums transition-colors duration-120 max-lg:h-13 lg:flex-1 ${
            running ? 'bg-white/8' : 'bg-primary text-primary-content hover:bg-[oklch(77%_.15_230)] disabled:bg-white/8 disabled:text-base-content/75'
          }`}
        >
          {running && (
            <span aria-hidden="true" className="absolute inset-0 origin-left bg-[oklch(48%_.11_232)] transition-transform duration-1000 ease-linear motion-reduce:transition-none" style={{ transform: `scaleX(${running.progress})` }} />
          )}
          <span className="relative flex items-center gap-2">{label}</span>
        </button>
      </div>
    </div>
  )
}
