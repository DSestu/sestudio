import { useEffect, useState } from 'react'
import { voicesAhead } from '../../aiPhrases'
import { LANGUAGE, readAsk, voicesPhase, voicesSay, type PanelVoices, type VoicesAsk } from '../../aiVoices'
import { castVerdict, useCastNotice, useLostPlace } from '../../castState'
import { useAiSetup } from '../../useAiSetup'
import { useCastChange } from '../../useCastChange'
import type { CastPlayback } from '../../useCastPlayback'
import { useCastTracks } from '../../useCastTracks'
import type { Choice } from '../Segments'
import { usePictureChoices } from '../watch/usePictureChoices'

/** How long a TV may be silent before the way back to this device is offered. */
const LONG_MS = 15_000

const asked = (ask: Partial<VoicesAsk>) =>
  ask.dub ? `${LANGUAGE[ask.dub]} voices`
    : ask.subs ? (ask.subs === 'src' ? 'AI subtitles' : `${LANGUAGE[ask.subs]} subtitles`)
      : ask.dub === '' ? 'the original voices' : ask.subs === '' ? 'no subtitles' : 'that balance'

/** What the panel and the bar say of a cast, what may be picked for it, and
 *  what was picked and is not on the TV yet. */
export function useCastReport(play: CastPlayback) {
  const tracks = useCastTracks(play)
  const { pending, refused, changed, change } = useCastChange({ play, tracks })
  const { metrics: m, voices: state, target, reach, position } = play
  const tv = target === 'dlna'

  const [long, setLong] = useState(false)
  const silent = reach !== 'ok'
  useEffect(() => {
    if (!silent) return
    const t = window.setTimeout(() => setLong(true), LONG_MS)
    return () => { window.clearTimeout(t); setLong(false) }
  }, [silent])

  // Pressed later, so what they name is known by then.
  const pictured = usePictureChoices({
    options: play.options, quality: play.quality || undefined, fps: play.fps, qualities: undefined, playing: 0, link: null,
    live: m?.ai_speed ?? null, auto: false,
    setQuality: q => change({ tab: 'picture', want: { quality: q ?? 0 }, asked: `${q ?? best}p`, still: `at ${height}p` }),
    setFps: r => change({ tab: 'picture', want: { fps: r }, asked: `${Math.round(r || src)} fps`, still: `at ${Math.round(rate)} fps` }),
  })
  const { src, height, rate, c } = pictured
  const { best } = c
  const [setup] = useAiSetup(pictured.preparing)
  const wantsQ = pending.picture?.want.quality, wantsFps = pending.picture?.want.fps
  const mark = (choice: Choice, busy: boolean): Choice => (busy ? { ...choice, busy } : choice)
  const choices = {
    ...pictured,
    qualities: pictured.qualities.map(q => mark(q, wantsQ !== undefined && q.id === (wantsQ ? String(wantsQ) : 'source'))),
    rateChoice: (r: number) => mark(pictured.rateChoice(r), wantsFps !== undefined && r === (wantsFps || src)),
  }

  const ask = readAsk(state?.asked)
  const can = { dub: !!state?.dub, subtitles: !!state?.subtitles, balance: !!state?.balance }
  const phase = voicesPhase(ask, state, position)
  const say = voicesSay(ask, state, position)
  const playsThem = phase === 'on' || phase === 'done'
  const hears = ask.dub && playsThem ? `${LANGUAGE[ask.dub]} voices` : state?.language ? `in ${state.language}` : 'as before'
  const sound = (want: { audio?: number; caption?: number | null }, name: string, still: string) => change({ tab: 'sound', want, asked: name, still })
  const read = tracks.captions.find(x => x.on)?.label
  const voices: PanelVoices = {
    ask: state?.asked ?? '', state, audio: tracks.audio, captions: tracks.captions,
    onAsk: next => change({ tab: 'sound', want: { ask: next }, asked: asked(next), still: next.dub === undefined && next.subs !== undefined ? 'with the same subtitles' : hears }),
    onAudio: i => sound({ audio: i }, tracks.audio[i].label, `in ${tracks.audio.find(a => a.on)?.label ?? 'the same language'}`),
    onCaption: i => sound({ caption: i }, i === null ? 'no subtitles' : `${tracks.captions[i].label} subtitles`, read ? `with ${read} subtitles` : 'without subtitles'),
    coming: pending.sound?.want,
  }

  const speed = c.drawn ? m?.ai_speed ?? null : null
  const behind = c.drawn && (play.fallen || (speed !== null && speed < 1))
  const waiting = !play.video || play.live || play.paused || silent ? null
    : position <= 0 ? 'tv' as const
      : play.mode === 'ai' && m && !play.pieces.length && !play.fallen ? 'frames' as const : null
  // At the end of the film there is little left to make.
  const ending = play.duration > 0 && play.duration - position < 12
  const clash = !!state?.clash && c.drawn
  const verdict = castVerdict({
    tv: play.device || 'The TV', reach, long, notice: useCastNotice(), place: useLostPlace(), refused, changed, waiting,
    slow: tv && !play.fallen ? speed : null, subtitles: can.subtitles && ask.dub !== '',
    playing: {
      failed: false, paused: play.paused, cells: pictured.cells, current: pictured.cur, height, best: height === best, link: null, behind,
      aiShown: play.aiShown, aiIn: null, serverAhead: play.mode === 'untouched' || ending ? null : m?.ahead ?? null, working: m?.working ?? null,
      clientAhead: Infinity, sourceFps: src, shown: null, dropped: { lately: 0, minute: 0 },
      busy: m?.gpu && m.gpu.load >= 90 ? { label: 'GPU', value: m.gpu.load } : undefined,
      voices: { clash, say, dub: ask.dub && playsThem ? `${LANGUAGE[ask.dub]} voices` : null },
    },
  })
  const made = state?.done ? null : voicesAhead(state, position, 0).made
  return {
    verdict, choices, setup, voices, can, ask, clash, speed, change, refused,
    /** The AI voices are asked of a server that makes them. */
    voiced: phase !== 'none' && phase !== 'refused',
    /** How much of them is made past here; null for all there is. */
    made,
    /** How near what AI makes is: 1 once it is on the TV. */
    drawnFill: play.aiShown ? 1 : 0, voicesFill: playsThem ? 1 : 0,
  }
}
export type CastReport = ReturnType<typeof useCastReport>
