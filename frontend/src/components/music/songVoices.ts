import { useEffect, useRef, useSyncExternalStore } from 'react'
import { readAsk, type VoicesAsk } from '../../aiVoices'
import { voicesState, type VoicesState } from '../../api'
import { queueActions, positionNow, clockSkew, type QueueItem, type QueueState, type TrackInfo } from '../../musicQueue'

// The lyrics, the balance between singer and music, and the dub of speech
// (docs/SPEC-ai-voices.md, D8). What is asked lives in the queue, so every page
// and the TV play the same; how far the server is with it is told here.

/** One line of a song: *text* in the language asked, *src* as it is sung. */
export interface SongLine { a: number; b: number; text: string; src?: string }

interface Song {
  /** The voiced file's address: the track and what is asked of it. */
  url: string
  /** null when the server could not read the track. */
  state: VoicesState | null
  lines: SongLine[]
}

let flags: VoicesState | null = null
let song: Song | null = null
let shown = false
/** Tracks whose AI sound is ready to be played, by id. */
const voiced = new Map<string, string>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach(l => l())
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** What may be asked of a track; null until known, or with every AI voice off. */
export const useSongFlags = () => useSyncExternalStore(subscribe, () => flags)
/** Whether this page shows the lyrics. */
export const useLyricsShown = () => useSyncExternalStore(subscribe, () => shown)
export const useSong = () => useSyncExternalStore(subscribe, () => song)

export const songAsk = (q: Pick<QueueState, 'voices'>, item: QueueItem | undefined): VoicesAsk =>
  readAsk(`${item?.dub ?? ''},${q.voices || '0,'}`)

export function voicedUrl(item: QueueItem, ask: VoicesAsk): string {
  return `/api/music/voiced.wav?${new URLSearchParams({
    library: item.library, track: item.track_id, ask: `${ask.dub},${ask.balance},${ask.subs}`,
  })}`
}

/** Where a track is to be played from: its AI sound once that is ready, or itself. */
export const soundOf = (info: (id: string) => TrackInfo | undefined) => (id: string) => {
  const own = info(id)
  const url = voiced.get(id)
  return own && url ? { ...own, url } : own
}

/** Ask something else of the queue. A dub is for the speech playing: the rest
 *  of its album in the queue, and never a song. */
export function askSong(q: QueueState, info: (id: string) => TrackInfo | undefined, next: Partial<VoicesAsk>) {
  const item = q.items[q.current]
  const ask = { ...songAsk(q, item), ...next }
  const album = item && info(item.track_id)?.album
  const dubbed = next.dub === undefined || !item ? [] : q.items.filter(i =>
    i === item || (album && i.library === item.library && info(i.track_id)?.album === album))
  const voices = ask.balance || ask.subs ? `${ask.balance},${ask.subs}` : ''
  void queueActions.setVoices(voices, ask.dub, dubbed.map(i => i.item_id))
}

const KEPT = 'music.lyrics'
export function showLyrics(q: QueueState, info: (id: string) => TrackInfo | undefined, on: boolean) {
  shown = on
  const { subs } = songAsk(q, undefined)
  if (on && !subs && flags?.subtitles) {
    const last = localStorage.getItem(KEPT)
    askSong(q, info, { subs: last === 'fr' || last === 'en' ? last : 'src' })
  } else if (!on && subs) {
    localStorage.setItem(KEPT, subs)
    askSong(q, info, { subs: '' })
  }
  tell()
}

/** Whether enough of a track is made to go over to it from *at*. */
export const ready = (state: VoicesState | null, at: number) =>
  !!state && !state.error && (!!state.done || ((state.starts ?? 1) <= 0 && (state.until ?? 0) - at > 8))

/** Keeps the server making what is asked of the playing track, then of the next. *open*: the player is on screen. Mount once. */
export function useSongVoices(q: QueueState, open: boolean) {
  useEffect(() => {
    if (!open) return
    // Asked again each time the player opens: Settings may have changed.
    void voicesState({ url: '', ask: '', position: 0, playing: false }).then(next => { flags = next; tell() })
  }, [open])
  const item = q.items[q.current]
  const after = q.items[q.current + 1]
  const urlOf = (i: QueueItem | undefined) => {
    const ask = songAsk(q, i)
    return i && (ask.dub || ask.balance || ask.subs) ? voicedUrl(i, ask) : ''
  }
  const url = urlOf(item)
  const next = urlOf(after)
  const now = useRef(q)
  useEffect(() => { now.current = q })
  useEffect(() => {
    for (const [id, of] of voiced) if (of !== url && of !== next) voiced.delete(id)
    if (song?.url !== url) song = null
    tell()
    if (!url) return
    let on = true
    let timer = 0
    let have = ''
    const place = () => positionNow(now.current, clockSkew(), Date.now())
    const look = async (of: string, id: string, playing: boolean) => {
      const position = playing || of === url ? place() : 0
      const ask = new URLSearchParams(of.split('?')[1]).get('ask')!
      const state = await voicesState({ url: of, ask, position, playing, have: of === url ? have : undefined })
      if (on && ready(state, position) && !/^,0,/.test(ask) && voiced.get(id) !== of) {
        voiced.set(id, of)
        tell()
      }
      return state
    }
    const poll = async () => {
      const state = await look(url, item.track_id, now.current.playing)
      if (!on) return
      // A server that does not answer for once does not take the lines away.
      if (state || !song) {
        if (state?.lines) have = state.lines_at ?? ''
        song = { url, state, lines: state?.lines ?? song?.lines ?? [] }
        tell()
      }
      const ahead = state?.done && next ? await look(next, after.track_id, false) : null
      if (on) timer = window.setTimeout(poll, state?.done && (!next || ahead?.done) ? 10_000 : 2000)
    }
    void poll()
    return () => { on = false; window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the items are named by their addresses
  }, [url, next])
}
/** Renders again when a track's AI sound becomes ready. */
export const useVoiced = () => useSyncExternalStore(subscribe, () => [...voiced.values()].join(' '))

/** The line sung at *at*, or the last one sung before; -1 ahead of the first. */
export const lineAt = (lines: SongLine[], at: number) => lines.findLastIndex(l => l.a <= at + 0.15)
