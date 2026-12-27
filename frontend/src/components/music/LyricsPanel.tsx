import { memo, useEffect, useRef, useState } from 'react'
import { voicesLine, writeAsk } from '../../aiVoices'
import type { QueueState, TrackInfo } from '../../musicQueue'
import { reducedMotion } from '../../motion'
import { usePosition } from './player'
import { seekTo } from './scrub'
import { askSong, lineAt, showLyrics, songAsk, useSong, useSongFlags, type SongLine } from './songVoices'

/** Seconds the words stay where they were scrolled to before they follow the song again. */
const HELD = 4000

/** The words of a song in time with it, their translation, and what AI does to its sound (docs/SPEC-ai-voices.md, D8). */
export default function LyricsPanel({ q, info, duration, tv = false, small = false }: {
  q: QueueState
  info: (id: string) => TrackInfo | undefined
  duration: number
  tv?: boolean
  /** A phone: the choices wait behind a button, for the words to have the room. */
  small?: boolean
}) {
  const flags = useSongFlags()
  const song = useSong()
  const ask = songAsk(q, q.items[q.current])
  const position = usePosition(q, duration)
  // Moved by hand, sent once let go: each change makes the sound again.
  const [balance, setBalance] = useState<number | null>(null)
  const send = () => {
    if (balance !== null && balance !== ask.balance) askSong(q, info, { balance })
    setBalance(null)
  }
  const [options, setOptions] = useState(false)
  const choosing = options || !small || !flags?.subtitles
  const lines = song?.lines ?? []
  const asked = !!writeAsk(ask)
  const line = !asked ? ''
    : song && !song.state ? 'AI voices cannot read this track.'
      : voicesLine(ask, song?.state ?? null, position).replace('AI subtitles', 'AI lyrics')
  const done = song?.state?.done
  const row = 'flex min-h-11 items-center justify-between gap-3'
  const select = 'select select-sm max-md:h-11 w-36'
  return (
    <section data-lyrics aria-label="Lyrics" className="flex h-full min-h-0 flex-col bg-base-200">
      {!tv && (
        <div className="shrink-0 border-b border-base-content/10 px-4 pt-2 pb-2 text-sm short:pt-1 short:pb-1">
          <div className={row}>
            <h3 className="font-semibold">{flags?.subtitles ? 'Lyrics' : 'Voices'} <span className="font-normal text-base-content/60">(AI)</span></h3>
            {small && flags?.subtitles && (
              <button type="button" aria-expanded={options} onClick={() => setOptions(o => !o)} className="btn btn-ghost h-11 ml-auto font-normal">
                Options <svg className={`size-4 transition-transform ${options ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
              </button>
            )}
            <button type="button" aria-label="Close the lyrics" onClick={() => showLyrics(q, info, false)} className="-mr-2 grid size-10 max-md:size-11 place-items-center rounded-xl hover:bg-white/10">
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          {choosing && flags?.subtitles && (
            <label className={row}>
              <span>Translation</span>
              <select className={select} value={ask.subs === 'fr' || ask.subs === 'en' ? ask.subs : 'src'} onChange={e => askSong(q, info, { subs: e.target.value as 'src' })}>
                <option value="src">Off</option>
                <option value="fr">French (AI)</option>
                <option value="en">English (AI)</option>
              </select>
            </label>
          )}
          {choosing && flags?.balance && (
            <div className={row}>
              <span>Balance</span>
              <span className="flex items-center gap-2 text-xs">
                Karaoke
                <input
                  type="range" min={-100} max={100} step={10}
                  className="range range-xs range-primary w-24 max-md:my-4"
                  aria-label="Balance between the music and the voice"
                  aria-valuetext={(balance ?? ask.balance) === 0 ? 'As recorded' : `${Math.abs(balance ?? ask.balance)}% towards the ${(balance ?? ask.balance) < 0 ? 'music' : 'voice'}`}
                  title="Double-click for the original mix"
                  value={balance ?? ask.balance}
                  onChange={e => setBalance(Number(e.target.value))}
                  onPointerUp={send}
                  onKeyUp={send}
                  onBlur={send}
                  onDoubleClick={() => { setBalance(null); askSong(q, info, { balance: 0 }) }}
                />
                Voice
              </span>
            </div>
          )}
          {choosing && flags?.dub && (
            <label className={row} title="For podcasts, audiobooks and interviews: songs are not sung again">
              <span>Dub speech <span className="text-xs text-base-content/60">not songs</span></span>
              <select className={select} value={ask.dub} onChange={e => askSong(q, info, { dub: e.target.value as 'fr' })}>
                <option value="">Off</option>
                <option value="fr">French (AI)</option>
                <option value="en">English (AI)</option>
              </select>
            </label>
          )}
          {asked && !(done && lines.length) && <p role="status" className="pb-1 text-xs text-base-content/60">{line || 'AI lyrics on their way.'}</p>}
        </div>
      )}
      {ask.subs && (lines.length
        ? <Words key={song!.url} lines={lines} current={lineAt(lines, position)} tv={tv} />
        : <p className="m-auto px-6 text-center text-sm text-base-content/60">{done ? 'No words in this song.' : tv ? line || 'AI lyrics on their way.' : ''}</p>)}
    </section>
  )
}

/** The lines, the one sung in full light and kept in view. */
const Words = memo(function Words({ lines, current, tv }: { lines: SongLine[]; current: number; tv: boolean }) {
  const box = useRef<HTMLOListElement>(null)
  // Scrolled by hand: left there a moment.
  const held = useRef(0)
  const hold = () => { held.current = Date.now() + HELD }
  const first = useRef(true)
  useEffect(() => {
    const el = box.current
    const at = el?.children[Math.max(0, current)] as HTMLElement | undefined
    if (!el || !at || Date.now() < held.current) return
    el.scrollTo({ top: at.offsetTop - el.clientHeight * 0.35, behavior: first.current || reducedMotion() ? 'auto' : 'smooth' })
    first.current = false
  }, [current, lines.length])
  return (
    <ol ref={box} onWheel={hold} onTouchMove={hold} onPointerDown={hold} className={`relative min-h-0 flex-1 overflow-y-auto overscroll-contain py-6 ${tv ? 'px-8' : 'px-2'}`}>
      {lines.map((l, i) => (
        <li key={l.a} aria-current={i === current || undefined}>
          <button
            type="button"
            onClick={() => { held.current = 0; seekTo(l.a) }}
            className={`block w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/6 ${tv ? 'text-2xl' : 'text-lg'} leading-snug ${i === current ? 'text-base-content' : 'text-base-content/55'}`}
          >
            <span className="block font-semibold text-pretty">{l.src ?? l.text}</span>
            {l.src && l.src !== l.text && <span className={`mt-0.5 block text-pretty ${tv ? 'text-xl' : 'text-sm'}`}>{l.text}</span>}
          </button>
        </li>
      ))}
    </ol>
  )
})
