import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getPreference, putPreference, voicesState, type StreamSource, type VoicesState } from './api'
import { fmtTime } from './components/music/format'
import type { Choice as Segment } from './components/Segments'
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

/** *ask* for a cast. A Chromecast fetches each piece once and shows only what
 *  is in it: subtitles in the picture, and a piece almost ready is waited for. */
export function castAsk(ask: string, mode: 'dlna' | 'chromecast'): string {
  return ask && mode === 'chromecast' ? `${ask},b` : ask
}

export function readAsk(text: unknown): VoicesAsk {
  const found = typeof text === 'string' && /^(|fr|en),(-?\d{1,3}),(|src|fr|en)(?:,b)?$/.exec(text)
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
  // The lines are only sent when they change.
  state = next && !next.lines && next.lines_at !== undefined && next.lines_at === state?.lines_at ? { ...next, lines: state.lines } : next
  tell()
}
export function useVoicesState(): VoicesState | null {
  return useSyncExternalStore(subscribe, () => state)
}

/** Where the AI voices are for a video that plays elsewhere, or is about to:
 *  asked every couple of seconds, which is also what keeps them being made.
 *  Not asked at all with '' for *url*, and once where none is switched on. */
export function useVoicesOf(url: string, now: Omit<Parameters<typeof voicesState>[0], 'url'>): [VoicesState | null, (asked: string) => void] {
  const [found, setFound] = useState<{ url: string; state: VoicesState } | null>(null)
  const latest = useRef(now)
  useEffect(() => { latest.current = now })
  // A change being sent outranks an answer already on its way.
  const sent = useRef(0)
  const { ask, live } = now
  useEffect(() => {
    if (!url) return
    let on = true
    let timer = 0
    const poll = async () => {
      const at = Date.now()
      const next = await voicesState({ ...latest.current, url, ask, live })
      if (!on) return
      if (next && at >= sent.current) setFound({ url, state: next })
      if (!next || next.dub || next.subtitles || next.balance) timer = window.setTimeout(poll, 2000)
    }
    void poll()
    return () => { on = false; window.clearTimeout(timer) }
  }, [url, ask, live])
  const sending = (asked: string) => {
    sent.current = Date.now() + 1000
    setFound(f => f && { ...f, state: { ...f.state, asked, clash: false } })
  }
  return [found?.url === url ? found.state : null, sending]
}

/** What is asked, as a sentence starts with it. */
export const whatOf = (ask: VoicesAsk) => ask.dub ? `${LANGUAGE[ask.dub]} voices` : ask.balance ? 'Balance' : 'AI subtitles'
/** All that is asked and switched off in Settings; [] while any of it is not. */
function refusedOf(ask: VoicesAsk, state: VoicesState): string[] {
  const refused = [ask.dub && !state.dub && 'dubbing', ask.subs && !state.subtitles && 'subtitles', ask.balance && !state.balance && 'balance'].filter(r => typeof r === 'string' && r !== '')
  return refused.length === [ask.dub, ask.subs, ask.balance].filter(Boolean).length ? refused as string[] : []
}

/** Where what is asked stands: `coming` before there is a time to tell, `wait`
 *  while there is, `plain` once the player gave up on it. */
export type VoicesPhase = 'none' | 'refused' | 'setup' | 'broken' | 'error' | 'plain' | 'done' | 'coming' | 'wait' | 'behind' | 'on'
export function voicesPhase(ask: VoicesAsk, state: VoicesState | null, at: number): VoicesPhase {
  if (!state || !writeAsk(ask)) return 'none'
  if (refusedOf(ask, state).length) return 'refused'
  if (state.setup) return state.setup.error ? 'broken' : 'setup'
  if (state.error) return 'error'
  if (state.plain) return 'plain'
  if (state.done) return 'done'
  if (state.until == null || (state.live ? (state.starts ?? 2) > 1 : state.starts == null)) return 'coming'
  if (state.starts! > 1) return 'wait'
  return state.until - at < (state.live ? 1 : 6) ? 'behind' : 'on'
}

/** The one line under the rows: what is on its way, or in the way. */
export function voicesLine(ask: VoicesAsk, state: VoicesState | null, at: number): string {
  const phase = voicesPhase(ask, state, at)
  if (!state || phase === 'none') return ''
  const what = whatOf(ask)
  const their = ask.dub || !ask.balance ? 'their' : 'its'
  const plays = ask.dub ? ' Original voices until then.' : ''
  const busy = state.crowded ? ' Other programs hold memory on the graphics card, which slows this.' : ''
  const speed = state.speed != null ? `, made ${state.speed.toFixed(1)}× ${state.speed < 1 ? 'the speed of' : 'faster than'} playback` : ''
  switch (phase) {
    case 'refused': return `AI ${refusedOf(ask, state).join(' and ')} is off in Settings.`
    case 'broken': return `AI voices could not be installed: ${state.setup!.error}`
    case 'setup': return `AI voices are being installed${state.setup!.progress != null ? `, ${Math.round(state.setup!.progress * 100)}%` : ''}.${plays}`
    case 'error': return `${what} stopped: ${state.error} The original plays.`
    case 'plain': return `${what} loaded too slowly, so the original plays. Trying again by itself.`
    case 'done': return `${what} ready to the end.`
    case 'coming': return state.live
      ? `${what} on ${their} way. Live plays 30 s late from now on, the time they take.`
      : `${what} on ${their} way${state.loading ? ': the AI is loading, which takes about a minute' : ''}.${plays}${busy}`
    case 'wait': return `${what} in about ${Math.ceil(state.starts!)} s.${plays}`
    case 'behind': return `${what} fell behind${speed}.${ask.dub ? ' Original voices until they catch up.' : ''}${busy}`
    case 'on': return state.live ? `${what} on, 30 s behind the live${speed}.` : `${what} ready up to ${fmtTime(state.until!)}${speed}.`
  }
}

/** What the Playback panel's headline has to say of them, null while they play
 *  or nothing is asked. */
export function voicesSay(ask: VoicesAsk, state: VoicesState | null, at: number): { tone: 'warn' | 'ai'; title: string; line: string; behind?: boolean } | null {
  const what = whatOf(ask)
  const s = ask.dub || !ask.balance ? '' : 's'
  const until = ask.dub ? 'Original voices until then.' : 'The original plays until then.'
  switch (voicesPhase(ask, state, at)) {
    case 'broken': return { tone: 'warn', title: 'AI voices could not be installed', line: state!.setup!.error! }
    case 'setup': return { tone: 'ai', title: 'AI voices are being installed', line: `${state!.setup!.progress != null ? `${Math.round(state!.setup!.progress * 100)}%. ` : ''}${until}` }
    case 'error': return { tone: 'warn', title: `${what} stopped`, line: state!.error! }
    case 'plain': return { tone: 'warn', title: `${what} loaded too slowly`, line: 'The original plays. Trying again by itself.' }
    case 'coming': return { tone: 'ai', title: state!.loading ? 'The AI voices are loading' : `${what} start${s} soon`, line: state!.loading ? `About a minute. ${until}` : state!.live ? 'Live plays 30 s late from now on, the time they take.' : until }
    case 'wait': return { tone: 'ai', title: `${what} start${s} in ${Math.ceil(state!.starts!)} s`, line: until }
    case 'behind': return {
      tone: 'warn', behind: true, title: `${what} fell behind`,
      line: state!.crowded ? 'Other programs hold memory on the graphics card.' : ask.dub ? 'Original voices until they catch up.' : 'The original plays until then.',
    }
    default: return null
  }
}

export function balanceText(balance: number): string {
  return balance === 0 ? 'Original mix'
    : balance === 100 ? 'Voices alone'
      : balance === -100 ? 'Background alone'
        : balance > 0 ? `Background ${balance}% quieter` : `Voices ${-balance}% quieter`
}

interface Row {
  label: string
  /** The one playing. */
  on: boolean
}

/** What the Playback panel chooses the sound and the subtitles with. */
export interface PanelVoices {
  /** As `writeAsk` writes it. */
  ask: string
  state: VoicesState | null
  /** The file's own tracks; empty where they are not known. */
  audio: Row[]
  /** The video's own subtitles. */
  captions: Row[]
  onAsk: (next: Partial<VoicesAsk>) => void
  onAudio: (index: number) => void
  onCaption: (index: number | null) => void
  /** Asked for of a cast, and not yet what plays. */
  coming?: { ask?: Partial<VoicesAsk>; audio?: number; caption?: number | null }
}

/** The tracks of the video itself, in words: "Track 1" alone says nothing.
 *  None is on while *dubbed*. */
export function tracksOf({ audio, state, onAsk, onAudio, coming }: PanelVoices, dubbed: boolean): Segment[] {
  const back = () => { if (dubbed) onAsk({ dub: '' }) }
  if (audio.length > 1) {
    return audio.map((a, i) => ({ id: String(i), text: a.label, on: !dubbed && a.on, busy: coming?.audio === i || (coming?.ask?.dub === '' && a.on), pick: () => { back(); if (!a.on) onAudio(i) } }))
  }
  const named = audio[0] && !/^track \d+$/i.test(audio[0].label) ? audio[0].label : null
  return [{ id: '0', text: named ?? state?.language ?? 'Original', on: !dubbed, busy: coming?.ask?.dub === '', pick: back }]
}

/** What is heard and read, in a few words. */
export function soundPicked(voices: PanelVoices, can: { dub: boolean; subtitles: boolean }, slowed = false): string {
  const ask = readAsk(voices.ask)
  const caption = voices.captions.find(x => x.on)?.label
  const spoken = can.dub && ask.dub ? LANGUAGE[ask.dub] : tracksOf(voices, false).find(t => t.on)?.text ?? ''
  const written = !can.subtitles || !ask.subs ? caption : ask.subs === 'src' ? voices.state?.language ?? 'spoken' : LANGUAGE[ask.subs]
  if (slowed) return `Slowed, ${written ? `${written} subtitles` : 'no subtitles'}`
  return !written ? `${spoken}, no subtitles` : written === spoken ? `${spoken} voices and subtitles` : `${spoken}, ${written} subtitles`
}
