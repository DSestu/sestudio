import { useTrackInfo, type QueueState } from '../../musicQueue'
import { showLyrics, songAsk, useLyricsShown, useSongFlags } from './songVoices'

/** Opens the lyrics, the balance and the dub of speech. Not there unless one is switched on in Settings. */
export default function LyricsButton({ q, className }: { q: QueueState; className: string }) {
  const flags = useSongFlags()
  const shown = useLyricsShown()
  const info = useTrackInfo(q)
  if (!flags || !(flags.subtitles || flags.balance || flags.dub)) return null
  const ask = songAsk(q, q.items[q.current])
  const on = shown || !!ask.balance || !!ask.dub
  const name = flags.subtitles ? 'Lyrics' : 'Voices'
  return (
    <button
      aria-label={name}
      aria-pressed={shown}
      title={`${name} (AI)`}
      disabled={q.current < 0}
      onClick={() => showLyrics(q, info, !shown)}
      className={`grid place-items-center disabled:opacity-40 ${on ? 'bg-primary/20 text-primary hover:bg-primary/30' : 'bg-white/6 hover:bg-white/10'} ${className}`}
    >
      <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM6 11a6 6 0 0012 0M12 17v4M9 21h6" />
      </svg>
    </button>
  )
}
