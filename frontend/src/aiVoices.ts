import { useEffect, useSyncExternalStore } from 'react'
import { getPreference, putPreference, type StreamSource, type VoicesState } from './api'
import { fmtTime } from './components/music/format'
import type { PlayableEpisode } from './providers'
import { episodeKey } from './watchState'

// The AI dub, the AI subtitles and the voices' balance a video plays with,
// shared between the player and the rows that set them. Remembered per series
// on the server, for the next episode and the next screen
// (docs/SPEC-ai-voices.md, D4).

export type Dub = 'fr' | 'en'
export interface VoicesAsk {
  /** The language dubbed in, '' for the video's own voices. */
  dub: '' | Dub
  /** -100 the background alone, 0 as it is, 100 the voices alone. */
  balance: number
  /** AI subtitles: a language, 'src' for what is spoken, '' for none. */
  subs: '' | 'src' | Dub
}

export const NO_VOICES: VoicesAsk = { dub: '', balance: 0, subs: '' }
export const LANGUAGE: Record<Dub, string> = { fr: 'French', en: 'English' }

/** As the server reads it (`Ask` in voices/sound.py); '' when nothing is asked. */
export function writeAsk({ dub, balance, subs }: VoicesAsk): string {
  return dub || balance || subs ? `${dub},${balance},${subs}` : ''
}

export function readAsk(text: unknown): VoicesAsk {
  const found = typeof text === 'string' && /^(|fr|en),(-?\d{1,3}),(|src|fr|en)$/.exec(text)
  return found
    ? { dub: found[1] as VoicesAsk['dub'], balance: Number(found[2]), subs: found[3] as VoicesAsk['subs'] }
    : NO_VOICES
}

/** The preference a series' choice is kept under. The server makes the same
 *  of a followed series' name (`voices.preference`): keep the two alike. */
export function voicesPreference(series: string): `ai_voices:${string}` {
  return `ai_voices:${series.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`
}

/** 'fr' or 'en' for a track's or a release's own code ('fre', 'vostfr'…). */
function dubOf(lang: string): Dub | null {
  return /^(fr|fre|fra|french)\b/i.test(lang) ? 'fr' : /^(en|eng|english)\b/i.test(lang) ? 'en' : null
}

/** What a video already has in French or English, made by people. */
export function realLanguages(
  ep: Pick<PlayableEpisode, 'lang'>, source: Pick<StreamSource, 'subtitles' | 'audioLangs'> | null,
): { audio: Set<Dub>; subs: Set<Dub> } {
  const set = (langs: string[]) => new Set(langs.map(dubOf).filter(l => l !== null))
  const audio = set(source?.audioLangs ?? [])
  const subs = set((source?.subtitles ?? []).map(s => s.lang))
  if (/^(vf|vff|vfq|truefrench)$/i.test(ep.lang)) audio.add('fr')
  if (/^vostfr$/i.test(ep.lang)) subs.add('fr')
  return { audio, subs }
}

interface Choice {
  ask: VoicesAsk
  /** The episode a row was set by hand on: there it stands whatever the video has. */
  on?: string
  dub?: boolean
  subs?: boolean
}
const picks = new Map<string, Choice>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach(l => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** *pick* on an episode: a remembered AI choice gives way to the real thing. */
export function askOf(pick: Choice | undefined, key: string, real: ReturnType<typeof realLanguages>): VoicesAsk {
  if (!pick) return NO_VOICES
  const { dub, balance, subs } = pick.ask
  const here = pick.on === key
  return {
    dub: dub && real.audio.has(dub) && !(here && pick.dub) ? '' : dub,
    balance,
    subs: (subs === 'fr' || subs === 'en') && real.subs.has(subs) && !(here && pick.subs) ? '' : subs,
  }
}

/** The choice for *ep*, as `writeAsk` writes it: asked of the server the first
 *  time a series is seen. A private title's is held for the session alone. */
export function useVoicesAsk(ep: PlayableEpisode | null, source: StreamSource | null): string {
  const series = ep && voicesPreference(ep.series_name)
  const kept = Boolean(ep) && !ep?.private
  useEffect(() => {
    if (!series || !kept || picks.has(series)) return
    getPreference(series).then(value => {
      if (picks.has(series)) return
      picks.set(series, { ask: readAsk(value) })
      tell()
    }, () => {})
  }, [series, kept])
  return useSyncExternalStore(subscribe, () => voicesAsk(ep, source))
}

export function voicesAsk(ep: PlayableEpisode | null, source: StreamSource | null): string {
  if (!ep) return ''
  return writeAsk(askOf(picks.get(voicesPreference(ep.series_name)), episodeKey(ep), realLanguages(ep, source)))
}

export function pickVoices(ep: PlayableEpisode, next: Partial<VoicesAsk>): void {
  const series = voicesPreference(ep.series_name)
  const was = picks.get(series)
  const key = episodeKey(ep)
  const here = was?.on === key ? was : undefined
  const ask = { ...(was?.ask ?? NO_VOICES), ...next }
  picks.set(series, {
    ask, on: key,
    dub: next.dub !== undefined || here?.dub, subs: next.subs !== undefined || here?.subs,
  })
  if (!ep.private) void putPreference(series, writeAsk(ask)).catch(() => {})
  tell()
}

// How far the server is with what this browser plays, told by the player.
let state: VoicesState | null = null
export function setVoicesState(next: VoicesState | null): void {
  state = next
  tell()
}
export function useVoicesState(): VoicesState | null {
  return useSyncExternalStore(subscribe, () => state)
}

/** The one line under the rows: what is on its way, or in the way. */
export function voicesLine(ask: VoicesAsk, state: VoicesState | null, at: number): string {
  if (!state || !writeAsk(ask)) return ''
  const what = ask.dub ? `${LANGUAGE[ask.dub]} voices` : ask.balance ? 'Balance' : 'AI subtitles'
  const plays = ask.dub ? ' Original voices until then.' : ''
  const refused = [ask.dub && !state.dub && 'dubbing', ask.subs && !state.subtitles && 'subtitles', ask.balance && !state.balance && 'balance'].filter(Boolean)
  if (refused.length === [ask.dub, ask.subs, ask.balance].filter(Boolean).length) return `AI ${refused.join(' and ')} is off in Settings.`
  if (state.setup) {
    return state.setup.error
      ? `AI voices could not be installed: ${state.setup.error}`
      : `AI voices are being installed${state.setup.progress != null ? `, ${Math.round(state.setup.progress * 100)}%` : ''}.${plays}`
  }
  if (state.error) return `${what} stopped: ${state.error} The original plays.`
  if (state.done) return `${what} ready to the end.`
  const busy = state.crowded ? ' Other programs hold memory on the graphics card, which slows this.' : ''
  if (state.until == null || state.starts == null) return `${what} on ${ask.dub || !ask.balance ? 'their' : 'its'} way.${plays}${busy}`
  if (state.starts > 1) return `${what} in about ${Math.ceil(state.starts)} s.${plays}`
  const speed = state.speed != null ? `, made ${state.speed.toFixed(1)}× ${state.speed < 1 ? 'the speed of' : 'faster than'} playback` : ''
  if (state.until - at < 6) return `${what} fell behind${speed}.${ask.dub ? ' Original voices until they catch up.' : ''}${busy}`
  return `${what} ready up to ${fmtTime(state.until)}${speed}.`
}
