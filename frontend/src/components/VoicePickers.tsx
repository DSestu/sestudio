import { useState } from 'react'
import type { VoicesState } from '../api'
import { readAsk, voicesLine, type VoicesAsk } from '../aiVoices'

interface Row {
  label: string
  /** The one playing. */
  on: boolean
}

/** The sound, the subtitles and the voices' balance a video plays with: its own
 *  first, then those made by AI, and one line on how far these are. The same in
 *  the Playback panel, Send to TV and the casting bar (docs/SPEC-ai-voices.md,
 *  D4). A row shows only when there is a choice to make, and an AI one only
 *  once it is switched on in Settings. */
export default function VoicePickers({ ask: written, state, position, audio, captions, disabled, row, onAsk, onAudio, onCaption, onDropFrames }: {
  /** As `writeAsk` writes it. */
  ask: string
  state: VoicesState | null
  position: number
  /** The video's own tracks; empty where it has one, or they are not known. */
  audio: Row[]
  /** Its own subtitles, to choose from here even without AI. */
  captions: Row[]
  disabled?: boolean
  /** The classes of a row, and of its control. */
  row: { line: string; control: string }
  onAsk: (next: Partial<VoicesAsk>) => void
  onAudio: (index: number) => void
  onCaption: (index: number | null) => void
  /** Plays without AI frames, where they are drawn. */
  onDropFrames?: () => void
}) {
  const ask = readAsk(written)
  // Moved by hand, sent once let go: each change makes the sound again.
  const [balance, setBalance] = useState<number | null>(null)
  const send = () => {
    if (balance !== null && balance !== ask.balance) onAsk({ balance })
    setBalance(null)
  }
  const line = voicesLine(ask, state, position)
  const caption = captions.findIndex(c => c.on)
  return (
    <>
      {(state?.dub || audio.length > 1) && (
        <label className={row.line}>
          <span>Audio</span>
          <select
            className={row.control}
            disabled={disabled}
            value={state?.dub && ask.dub ? ask.dub : Math.max(0, audio.findIndex(a => a.on))}
            onChange={e => {
              const picked = e.target.value
              if (picked === 'fr' || picked === 'en') return onAsk({ dub: picked })
              if (ask.dub) onAsk({ dub: '' })
              if (audio.length > 1 && !audio[Number(picked)].on) onAudio(Number(picked))
            }}
          >
            <optgroup label="In this video">
              {audio.length > 1
                ? audio.map((a, i) => <option key={i} value={i}>{a.label}</option>)
                : <option value={0}>{audio[0]?.label || 'Original'}</option>}
            </optgroup>
            {state?.dub && (
              <optgroup label="Made by AI">
                <option value="fr">French (AI)</option>
                <option value="en">English (AI)</option>
              </optgroup>
            )}
          </select>
        </label>
      )}
      {(state?.subtitles || captions.length > 0) && (
        <label className={row.line}>
          <span>Subtitles</span>
          <select
            className={row.control}
            disabled={disabled}
            value={(state?.subtitles && ask.subs) || (caption < 0 ? 'off' : caption)}
            onChange={e => {
              const picked = e.target.value
              if (picked === 'src' || picked === 'fr' || picked === 'en') return onAsk({ subs: picked })
              if (ask.subs) onAsk({ subs: '' })
              onCaption(picked === 'off' ? null : Number(picked))
            }}
          >
            <option value="off">Off</option>
            {captions.length > 0 && (
              <optgroup label="In this video">
                {captions.map((c, i) => <option key={i} value={i}>{c.label}</option>)}
              </optgroup>
            )}
            {state?.subtitles && (
              <optgroup label="Made by AI">
                <option value="src">As spoken (AI)</option>
                <option value="fr">French (AI)</option>
                <option value="en">English (AI)</option>
              </optgroup>
            )}
          </select>
        </label>
      )}
      {state?.balance && (
        <div className={row.line}>
          <span>Balance</span>
          <span className="flex items-center gap-2 text-xs">
            Background
            <input
              type="range" min={-100} max={100} step={10}
              className="range range-xs range-primary w-24 sm:w-28 max-lg:my-4"
              aria-label="Balance between the background and the voices"
              aria-valuetext={describe(balance ?? ask.balance)}
              title="Double-click for the original mix"
              disabled={disabled}
              value={balance ?? ask.balance}
              onChange={e => setBalance(Number(e.target.value))}
              onPointerUp={send}
              onKeyUp={send}
              onBlur={send}
              onDoubleClick={() => { setBalance(null); onAsk({ balance: 0 }) }}
            />
            Voices
          </span>
        </div>
      )}
      {state?.clash && onDropFrames ? (
        <div role="alert" className="mt-2.5 basis-full col-span-full rounded-lg bg-warning/12 p-2.5 text-sm">
          <p>This graphics card can’t make the AI voices and AI frames together.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm max-lg:h-11" onClick={onDropFrames}>Keep the voices</button>
            <button type="button" className="btn btn-sm max-lg:h-11" onClick={() => onAsk({ dub: '', balance: 0 })}>Keep AI frames</button>
          </div>
        </div>
      ) : line && (
        <p role="status" className="mt-2 basis-full col-span-full text-xs/4.5 text-base-content/75">{line}</p>
      )}
    </>
  )
}

function describe(balance: number): string {
  return balance === 0 ? 'Original mix'
    : balance === 100 ? 'Voices alone'
      : balance === -100 ? 'Background alone'
        : balance > 0 ? `Background ${balance}% quieter` : `Voices ${-balance}% quieter`
}
