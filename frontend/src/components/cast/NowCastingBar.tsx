import { useEffect, useRef, useState } from 'react'
import { useBarsHidden } from '../../barsHidden'
import { useBrowserPlayerControls } from '../../browserPlayerControls'
import { playNext, useLockedNext } from '../../castQueue'
import { sayLostPlace } from '../../castState'
import { folderFileOf } from '../../listen'
import { listening, bringBack } from '../../listenPlayer'
import { pullBackFromTv } from '../../musicCast'
import { queueActions } from '../../musicQueue'
import type { Navigate } from '../../nav'
import { phoneStripRef, usePhoneStrip } from '../../phoneStrip'
import { castSettled, sameEpisode, useBrowserSession } from '../../playbackSession'
import { pullBackEpisode } from '../../pullback'
import { useCastPlayback, type CastPlayback } from '../../useCastPlayback'
import { useMedia } from '../../useMedia'
import { useModalBack } from '../../useModalBack'
import { useTvPicture } from '../../useTvPicture'
import { Glyph } from '../private/glyphs'
import BottomSheet from '../watch/BottomSheet'
import { useDialog } from '../watch/useDialog'
import CastAura from './CastAura'
import CastBar from './CastBar'
import CastCover from './CastCover'
import CastPanel from './CastPanel'
import TvPicture from './TvPicture'
import { useCastReport } from './useCastReport'

/** After a jump, the time the TV takes to say what it plays there. */
const JUMP_MS = 2500
const CLOSE_MS = 140
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * What plays on a TV, on every page while it does: a bar, and the panel it
 * opens (docs/SPEC-casting.md). Apart from the browser's player, which may be
 * on another episode.
 */
export default function NowCastingBar({ navigate }: { navigate: Navigate }) {
  const [open, setOpen] = useState(false)
  const play = useCastPlayback(open)
  const lockedNext = useLockedNext()
  // Only wide enough for both columns, or for the bar's own buttons.
  const wide = useMedia('(min-width: 768px)')
  usePhoneStrip(!!play && !wide)
  // The next cast starts at rest.
  if (!play && open) setOpen(false)
  if (!play) return null
  return lockedNext
    ? <Locked play={play} name={lockedNext.season ? `S${pad(lockedNext.season)}E${pad(lockedNext.number)}` : lockedNext.title} />
    : <Casting play={play} open={open} setOpen={setOpen} wide={wide} navigate={navigate} />
}

/** Its place at the foot of the page. On phones it rides up with the Discover
 *  menu (--discover-lift), and drops into the dock's place while that is away. */
const PLACE = 'fixed inset-x-0 z-40 max-md:inset-x-3 max-md:z-[39] md:bottom-4 md:left-27 md:px-6'

/** The next episode is private: the TV has stopped, and it asks before it plays. */
function Locked({ play, name }: { play: CastPlayback; name: string }) {
  const away = useBarsHidden()
  return (
    <div ref={phoneStripRef} className={`${PLACE} ${away ? 'max-md:bottom-3' : 'bottom-(--dock-top)'}`}>
      <div className="glass rounded-2xl border-[1.5px] border-error/80 md:mx-auto md:max-w-200 flex items-center gap-3 px-3 md:px-6 py-2">
        <span className="size-8 rounded-full bg-error text-error-content grid place-items-center shrink-0"><Glyph d="lock" className="size-4" /></span>
        <div className="min-w-0 flex-1" role="status">
          <span className="block font-medium truncate">{name} is locked</span>
          <span className="block text-xs text-error truncate">The TV stopped</span>
        </div>
        <button onClick={() => void playNext()} className="btn btn-error btn-sm max-md:h-11 shrink-0">Play next</button>
        <button onClick={() => play.stop()} aria-label="Stop casting" title="Stop casting" className="btn btn-ghost btn-sm btn-square max-md:size-11 text-error shrink-0">
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg>
        </button>
      </div>
    </div>
  )
}

function Casting({ play, open, setOpen, wide, navigate }: {
  play: CastPlayback
  open: boolean
  setOpen: (open: boolean) => void
  wide: boolean
  navigate: Navigate
}) {
  const { ep, music, sound, song } = play
  const browser = useBrowserSession()
  const controls = useBrowserPlayerControls()
  const away = useBarsHidden()
  const report = useCastReport(play)
  const picture = useTvPicture({ url: play.video ? play.url : '', position: play.position, duration: play.duration, ep, locked: play.locked })
  const close = () => setOpen(false)
  useModalBack(open && !wide, close)

  // The light round these controls: on while the TV plays AI frames, out for a
  // moment when it is sent elsewhere in the video.
  const bar = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [jumps, setJumps] = useState(0) // lately
  useEffect(() => {
    if (!jumps) return
    const t = window.setTimeout(() => setJumps(0), JUMP_MS)
    return () => window.clearTimeout(t)
  }, [jumps])
  const jumped = () => { setJumps(n => n + 1); sayLostPlace(null) }

  /** The page of what is on the TV. */
  function openTitle() {
    if (!ep) return
    if (!wide) close()
    const file = sound && listening()
    if (file) return navigate('listen', file.private ? {} : { s: file.storage, p: file.path })
    navigate('watch', { u: ep.page_url, t: ep.series_name, p: ep.poster_url, lang: ep.lang, ep: ep.number, f: folderFileOf(ep), src: ep.source })
  }

  /** The browser's player, if it is on the same episode, goes on from there. */
  function stop() {
    const at = play.position
    const own = castSettled()
    play.stop()
    if (own && ep && sameEpisode(ep, browser?.episode)) controls?.resumeAt(at)
  }

  const here = music ? { text: 'Listen here', go: () => void pullBackFromTv(music) }
    : sound ? { text: 'Listen here', go: bringBack }
      : ep ? { text: 'Watch here', go: () => pullBackEpisode(ep, play.position, play.duration, play.stop as () => void) } : null

  // One video of a channel, or one file, goes by its own title.
  const alone = !!ep && (sound || ep.source === 'youtube' || ep.source === 'twitch')
  const name = play.locked ? 'Something is playing' : music ? play.title : ep ? (alone ? ep.title : ep.series_name) || ep.title : play.title
  const episode = play.locked || !ep || !ep.season || music ? '' : `, episode ${ep.number}`
  const title = `${name || 'Casting'}${episode}`
  const full = music ? [play.title, song?.artist].filter(Boolean).join(', ') : episode ? `${name}, season ${ep!.season}${episode}` : title

  const seekBy = (by: number) => { jumped(); void play.seekBy(by) }
  const { verdict } = report
  const content = (
    <CastPanel
      play={play} report={report} picture={picture} title={full} wide={wide} here={here}
      onOpenTitle={ep && !music ? { text: sound ? `Back to the words of ${name}` : undefined, go: openTitle } : null}
      onClose={close} onSeek={to => { jumped(); return play.seek(to) as Promise<boolean> | void }} onSeekBy={seekBy} onStop={stop}
      onNext={music ? () => void queueActions.transport('next') : undefined}
    />
  )
  return (
    <>
      <div ref={phoneStripRef} className={`${PLACE} bottom-(--dock-top) max-md:transition-transform max-md:duration-300 max-md:ease-out motion-reduce:transition-none ${
        away ? 'max-md:translate-y-[4.125rem]' : 'max-md:translate-y-[calc(-1*var(--discover-lift,0px))]'}`}
      >
        <CastBar
          play={play} title={title} trouble={play.reach === 'tv' && verdict.kind === 'silent' ? 'The TV isn’t answering' : verdict.tone === 'warn' ? verdict.title : null} box={bar} away={away} hidden={open && wide}
          picture={play.video
            ? <TvPicture small picture={picture} off={play.reach === 'ok' ? undefined : 'silent'} className="w-16 shrink-0 md:w-20" />
            : <CastCover track={song?.id} className="size-10 rounded-lg md:size-12" />}
          onOpen={() => setOpen(true)} onSeekBy={seekBy} onHere={here} onNext={music ? () => void queueActions.transport('next') : undefined}
        />
      </div>
      {wide
        ? <Box open={open} onClose={close} box={box} narrow={!play.video || play.locked}>{content}</Box>
        : (
          <BottomSheet
            title="Remote for the TV" open={open} onClose={close} heading={false}
            className={`flex flex-col pb-[calc(0.75rem+env(safe-area-inset-bottom))]! bg-base-200! backdrop-blur-none! overflow-hidden! ${play.video && !play.locked ? 'h-[min(50rem,calc(100dvh-1.5rem))] max-h-none!' : 'max-h-[calc(100dvh-1.5rem)]!'}`}
          >
            <div ref={box} className="contents">{content}</div>
          </BottomSheet>
        )}
      <CastAura
        lit={{ on: play.aiShown && play.video && !jumps, jumped: jumps > 0, behind: play.behind, paused: play.paused, full: false }}
        bar={bar} panel={box} poster={ep?.poster_url} over={open && !wide}
      />
    </>
  )
}

/** The panel in the bar's place on desktop. The page behind can still be used,
 *  and it stays until closed. */
function Box({ open, onClose, box, narrow, children }: {
  open: boolean
  onClose: () => void
  box: React.RefObject<HTMLDivElement | null>
  narrow: boolean
  children: React.ReactNode
}) {
  const mounted = useDialog(open, onClose, box, CLOSE_MS)
  if (!mounted) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 left-27 z-41 px-6">
      <div
        ref={box} role="dialog" aria-label="Remote for the TV" tabIndex={-1} inert={!open}
        className={`pointer-events-auto mx-auto rounded-2xl bg-base-200 p-4.5 shadow-[0_0_0_1px_rgb(255_255_255/.1),0_24px_60px_rgb(0_0_0/.55)] outline-none transition-[opacity,translate] duration-140 ease-smooth motion-reduce:transition-none starting:translate-y-2 starting:opacity-0 ${
          narrow ? 'max-w-110' : 'max-w-200'} ${open ? '' : 'translate-y-2 opacity-0'}`}
      >
        {children}
      </div>
    </div>
  )
}
