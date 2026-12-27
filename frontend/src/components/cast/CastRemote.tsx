import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { CastPlayback } from '../../useCastPlayback'
import Slide from './Slide'
import { time } from './time'

/** After the last key, the time before the TV is sent there. */
const KEY_MS = 400
/** How long the TV may take to say it is where it was sent. */
const THERE_MS = 6000

const spoken = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60
  return [h && `${h} h`, (h || m) && `${m} min`, `${Math.floor(s % 60)} s`].filter(Boolean).join(' ')
}

export const Icon = ({ d, className = 'size-5', filled }: { d: string; className?: string; filled?: boolean }) => (
  <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
const NEXT = 'M16 6h2v12h-2zM4 6v12l10.5-6z'

/** Ten seconds, back or forward. */
export const Ten = ({ back, className }: { back?: boolean; className: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <g transform={back ? undefined : 'matrix(-1 0 0 1 24 0)'}><path d="M4.5 8.5A8.5 8.5 0 1 1 3.5 13M4 4v4.7h4.7" /></g>
    <text x="12" y="16.2" textAnchor="middle" fontSize="8" fontWeight="700" fill="currentColor" stroke="none">10</text>
  </svg>
)

export function PlayPause({ paused, onClick, className, icon }: { paused: boolean; onClick: () => void; className: string; icon: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play' : 'Pause'} className={`grid shrink-0 place-items-center rounded-full transition-colors duration-120 ${className}`}>
      <Icon filled d={paused ? 'M8 5v14l11-7z' : 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z'} className={icon} />
    </button>
  )
}

/** Where a cast is in its video, and going elsewhere in it. */
export function SeekBar({ play, onSeek }: { play: CastPlayback; onSeek: (to: number) => Promise<boolean> | void }) {
  const { duration, controls, paused, video, canSeek } = play
  // Counted on between two answers of the TV, as its timeline is.
  const [ticked, setTicked] = useState<number | null>(null)
  useEffect(() => {
    if (!video || paused) return
    const timer = window.setInterval(() => setTicked(controls.position()), 500)
    return () => { window.clearInterval(timer); setTicked(null) }
  }, [video, paused, controls])
  const real = ticked ?? play.position

  /** Where a finger or the keys hold it, then until the TV is there. */
  const [aim, setAim] = useState<{ to: number; sent: boolean } | null>(null)
  if (aim?.sent && Math.abs(play.position - aim.to) < 4) setAim(null)
  useEffect(() => {
    if (!aim?.sent) return
    const t = window.setTimeout(() => setAim(null), THERE_MS)
    return () => window.clearTimeout(t)
  }, [aim])
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const at = Math.min(aim?.to ?? real, duration || Infinity)
  const send = (to: number) => {
    setAim({ to, sent: true })
    void Promise.resolve(onSeek(to)).then(ok => { if (ok === false) setAim(null) })
  }
  const key = (e: KeyboardEvent) => {
    const by = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 60, PageDown: -60 }[e.key]
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? Math.max(0, duration - 10) : by === undefined ? null : Math.max(0, Math.min(duration, at + by))
    if (to === null) return
    e.preventDefault()
    setAim({ to, sent: false })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => send(to), KEY_MS)
  }
  return (
    <div>
      <Slide
        label="Position" says={`${spoken(at)} of ${spoken(duration)}`} value={at} max={duration} disabled={!canSeek || !duration}
        onMove={to => { window.clearTimeout(timer.current); setAim({ to, sent: false }) }}
        onLetGo={() => { if (aim && !aim.sent) send(aim.to) }} onKey={key}
      />
      <div aria-hidden="true" className="-mt-1.5 max-lg:-mt-2.5 flex justify-between text-xs tabular-nums text-base-content/85">
        <span>{time(at)}</span>
        <span>{duration ? `${time(Math.max(0, duration - at))} left` : ''}</span>
      </div>
    </div>
  )
}

const ROUND = 'grid shrink-0 place-items-center rounded-full size-9 max-lg:size-11 text-base-content/85 transition-colors duration-120 hover:bg-base-content/10 hover:text-base-content'

/** Play, jumps and volume of the TV. */
export function Remote({ play, onSeekBy, onNext }: { play: CastPlayback; onSeekBy: (by: number) => void; onNext?: () => void }) {
  const { volume, muted, canControlVolume } = play
  const percent = Math.round((muted ? 0 : volume) * 100)
  // A TV's usable range is narrow and loud: a point at a time.
  const step = play.target === 'dlna' ? 1 : 5
  const jump = (by: number, content: ReactNode) => (
    <button type="button" className={ROUND} onClick={() => onSeekBy(by)} aria-label={`${by < 0 ? 'Back' : 'Forward'} ${Math.abs(by) < 60 ? `${Math.abs(by)} seconds` : '1 minute'}`}>
      {content}
    </button>
  )
  return (
    <>
      <div className="flex items-center justify-center gap-4 lg:gap-3">
        {play.canSeek && <>{jump(-60, <span className="text-xs/3.5 tabular-nums">−1 min</span>)}{jump(-10, <Ten back className="size-8 lg:size-7" />)}</>}
        <PlayPause paused={play.paused} onClick={() => void play.playPause()} className="size-16 bg-base-content text-base-100 hover:bg-white lg:size-13.5" icon="size-8 lg:size-6" />
        {play.canSeek && <>{jump(10, <Ten className="size-8 lg:size-7" />)}{jump(60, <span className="text-xs/3.5 tabular-nums">+1 min</span>)}</>}
        {onNext && <button type="button" className={ROUND} onClick={onNext} aria-label="Next" title="Next"><Icon filled d={NEXT} className="size-6" /></button>}
      </div>
      {canControlVolume && (
        <div className="flex items-center gap-1">
          <button type="button" className={ROUND} onClick={() => void play.toggleMute()} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} title={muted ? 'Unmute' : 'Mute'}>
            <Icon d={`M5.5 15H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h1.5l4.8-4.7A1 1 0 0 1 12 5v14a1 1 0 0 1-1.7.7z${muted ? 'M17 9l5 6M22 9l-5 6' : 'M16 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11'}`} />
          </button>
          <button type="button" className={ROUND} onClick={() => void play.volumeBy(-step / 100)} aria-label="Volume down"><Icon d="M6 12h12" /></button>
          <Slide
            label="Volume" says={muted ? 'Muted' : `${percent}%`} value={percent} max={100} tint="bg-base-content/75" className="min-w-0 flex-1"
            onMove={v => void play.setVolume(v / 100)}
            onKey={e => {
              const by = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: 10, PageDown: -10 }[e.key]
              if (by === undefined) return
              e.preventDefault()
              void play.volumeBy(by / 100)
            }}
          />
          <button type="button" className={ROUND} onClick={() => void play.volumeBy(step / 100)} aria-label="Volume up"><Icon d="M12 6v12M6 12h12" /></button>
          <span aria-hidden="true" className="w-7 text-right text-[13px] tabular-nums">{percent}</span>
        </div>
      )}
    </>
  )
}
