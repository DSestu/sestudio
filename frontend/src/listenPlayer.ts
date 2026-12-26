import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  downloadedFileUrl, folderPageUrl, getPreference, heardIn, putPreference, ribbonsOf, shapeOf, voicedUrl, voicesState,
  type Said, type Span, type VoicesState,
} from './api'
import { LANGUAGE, writeAsk, type Dub } from './aiVoices'
import { folderOf, mediaKey, segments } from './browsePath'
import {
  LISTEN_SOURCE, PLAIN, againFrom, choiceKey, inOrder, pageAsk, readChoice, soundAsk, stepFrom, titleOf, tongues, type Choice,
} from './listen'
import { onTaken, takeSound } from './oneSound'
import { fileKey, fileProgress, saveProgress } from './watchState'
import type { PlayableEpisode } from './providers'

// The player of Media's audio files (docs/SPEC-media-listen.md §5 to §7): one
// sound for the app, that goes on when its page is left. The file plays as it
// is; once a dub or a balance is asked, its sound comes from the server, which
// sends the original wherever they are not made yet.

/** How often the server is told where it plays, which also keeps the words coming. */
const POLL_MS = 2000
const SAVE_MS = 5000
/** Seconds a line in the other language is waited for. */
const ASIDE_S = 15

export interface Listening {
  storage: string
  /** The file, from the storage's top. */
  path: string
  private: boolean
  title: string
  folder: string
  /** The audio files of its folder, in order. */
  files: string[]
  playing: boolean
  duration: number
  lines: Said[]
  read: Span[]
  language: string | null
  /** What the server says of its AI voices, null until it did. */
  state: VoicesState | null
  choice: Choice
  /** How loud it is all along, for a file nobody speaks in; null until asked. */
  shape: string | null
  /** Why it cannot be played at all. */
  error: string | null
  /** The line being said once in the other language, and whether it is still being made. */
  aside: { at: number; waiting: boolean } | null
  /** Something else took the sound: its bar is put away. */
  away: boolean
}

let now: Listening | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach(l => l())
const set = (patch: Partial<Listening>) => { if (now) { now = { ...now, ...patch }; tell() } }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useListening = (): Listening | null => useSyncExternalStore(subscribe, () => now)
export const listening = (): Listening | null => now

let el: HTMLAudioElement | null = null
/** What the sound comes from: '' for the file as it is, OWN for its own sound
 *  converted, else what is asked of the server. */
let from = ''
const OWN = 'own'
/** The sound that is loading to take over, and one that could not. */
let coming: string | null = null
let refused: string | null = null
let changing = 0
/** Bumped on each file opened: an answer about an earlier one is dropped. */
let opened = 0
let once: HTMLAudioElement | null = null
/** What this server can do, as it last said. */
let can: Pick<VoicesState, 'dub' | 'subtitles' | 'balance'> | null = null
let poll = 0
let have = ''
let saved = 0

export const position = (): number => el?.currentTime ?? 0

/** The place, read again a few times a second while it plays. */
export function usePlace(): number {
  const playing = useListening()?.playing
  const [at, setAt] = useState(position)
  useEffect(() => {
    const read = () => setAt(position())
    read()
    listeners.add(read)
    const timer = playing ? window.setInterval(read, 200) : 0
    return () => { listeners.delete(read); window.clearInterval(timer) }
  }, [playing])
  return at
}

/** Whether what plays is on screen in its folder, which its bar would only repeat. */
let shownHere = false
export function showHere(on: boolean) {
  if (on !== shownHere) { shownHere = on; tell() }
}
export const useShownHere = (): boolean => useSyncExternalStore(subscribe, () => shownHere)

const key = () => mediaKey(now!.storage, now!.path)

function episode(l: Listening): PlayableEpisode {
  return {
    number: 0, season: 0, title: l.title, series_name: segments(l.folder).pop() ?? l.title,
    embed_urls: {}, poster_url: '', page_url: folderPageUrl(l.storage, l.folder), lang: '', source: LISTEN_SOURCE,
    private: l.private || undefined, file_key: fileKey(l.storage, l.path), disk_path: mediaKey(l.storage, l.path),
  }
}
function save() {
  if (!now || !el || !el.duration) return
  saved = Date.now()
  saveProgress(episode(now), el.currentTime, now.duration || el.duration)
}

/** An element whose events are heard only while it is the one playing. */
function make(): HTMLAudioElement {
  const a = new Audio()
  a.preload = 'auto'
  const on = (name: string, f: () => void) => a.addEventListener(name, () => { if (a === el && now) f() })
  on('playing', () => { takeSound('listen'); set({ playing: true, error: null, away: false }) })
  on('pause', () => { if (!a.ended) set({ playing: false }); save() })
  on('durationchange', () => { if (isFinite(a.duration)) set({ duration: a.duration }) })
  on('timeupdate', () => { if (Date.now() - saved > SAVE_MS) save() })
  on('seeked', tell)
  on('ended', () => { set({ playing: false }); save(); next() })
  on('error', () => {
    // A browser that cannot play the file is sent its sound converted.
    if (from !== '') { set({ playing: false, error: 'The sound could not be played.' }); return }
    const playing = now!.playing || !a.paused
    load(a, OWN, a.currentTime)
    if (playing) void run(a)
  })
  return a
}
const urlOf = (sound: string) => sound ? voicedUrl(key(), sound === OWN ? '' : sound) : downloadedFileUrl(key())
/** The same element for every sound: a phone lets one play on that was once touched. */
function load(a: HTMLAudioElement, sound: string, t: number) {
  changing++
  coming = null
  from = sound
  a.src = urlOf(sound)
  a.currentTime = t
  a.defaultPlaybackRate = a.playbackRate = now!.choice.speed
}

/** Refused where nobody touched the page yet, after a reload: it waits for Play. */
const run = (a: HTMLAudioElement) => a.play().catch(() => { if (a === el && a.paused) set({ playing: false }) })

/** Go on from another sound without a gap: it loads a little ahead, and takes
 *  over once the one playing gets there. */
function change(ask: string) {
  const was = el
  const sound = ask || (from === OWN ? OWN : '')
  if (!was || sound === (coming ?? from) || sound === refused) return
  if (was.paused) { load(was, sound, was.currentTime); return }
  const turn = ++changing
  coming = sound
  const mine = () => turn === changing && el === was
  const ahead = () => Math.min(was.currentTime + 1.2 * was.playbackRate, was.duration || Infinity)
  let tries = 0
  let at = ahead()
  const then = make()
  then.src = urlOf(sound)
  then.currentTime = at
  then.defaultPlaybackRate = then.playbackRate = was.playbackRate
  let ready = false
  then.addEventListener('canplay', () => {
    if (!mine() || ready) return
    const left = at - was.currentTime
    if (left < 0 && tries++ < 3) { at = ahead(); then.currentTime = at; return }
    ready = true
    window.setTimeout(() => {
      if (!mine()) return
      if (was.paused) { load(was, sound, was.currentTime); return }
      then.playbackRate = was.playbackRate
      then.play().then(() => {
        if (!mine()) { then.pause(); return }
        el = then
        from = sound
        coming = null
        was.pause()
      }, () => { if (mine()) { load(was, sound, at); void run(was) } })
    }, Math.max(0, (left / was.playbackRate) * 1000))
  })
  then.addEventListener('error', () => { if (mine()) { coming = null; refused = sound } })
}

/** The sound follows what is picked, and what this server can do. */
function follow() {
  if (now && el) change(soundAsk(now.choice, now.language, can))
}

async function ask() {
  window.clearTimeout(poll)
  const at = opened
  if (!now) return
  // Unseen and paused, nobody waits for its words.
  if (!document.hidden || now.playing) {
    const t = now.aside?.waiting ? now.lines[now.aside.at].a : position()
    const asked = pageAsk(now.choice, now.language, can)
    const found = await voicesState({
      url: downloadedFileUrl(key()), position: t, playing: now.playing, reading: true, have,
      ask: writeAsk(now.aside?.waiting ? { dub: otherDub(now)!, balance: asked.balance, subs: '' } : asked),
    })
    if (at !== opened || !now) return
    if (found) {
      const { lines, read, ...state } = found
      can = { dub: found.dub, subtitles: found.subtitles, balance: found.balance }
      if (found.lines_at) have = found.lines_at
      if (!now.aside?.waiting) set({ state })
      set({ ...(lines && { lines }), ...(read && { read }), ...(found.language && { language: found.language }) })
      follow()
      // Nothing is switched on: there is nothing more to ask.
      if (!found.dub && !found.subtitles && !found.balance) return
    }
  }
  poll = window.setTimeout(ask, POLL_MS)
}

/** Play an audio file, from *at* or from where it stopped. */
export async function listenTo(storage: string, path: string, opts: { at?: number; play?: boolean; private?: boolean } = {}) {
  if (now?.storage === storage && now.path === path && el) {
    if (opts.at !== undefined) seek(opts.at)
    if (opts.play !== false && el.paused) void run(el)
    return
  }
  save()
  stopOnce()
  window.clearTimeout(poll)
  const turn = ++opened
  const folder = folderOf(path)
  const same = now?.storage === storage && now.folder === folder ? now : null
  have = ''
  const done = fileProgress(storage, path)
  const at = opts.at ?? (done && !done.watched ? done.position : 0)
  now = {
    storage, path, folder, private: opts.private ?? same?.private ?? false, title: titleOf(path), files: same?.files ?? [path],
    playing: false, duration: done?.duration ?? 0, lines: [], read: [], language: null, state: null, shape: null, error: null, aside: null,
    choice: same?.choice ?? PLAIN, away: false,
  }
  // Within the tap that asked for it, or a phone refuses to play.
  refused = null
  el ??= make()
  load(el, soundAsk(now.choice, null, can), at)
  if (opts.play !== false) void run(el)
  tell()
  const mine = () => turn === opened
  const about = heardIn(storage, path).then(h => {
    if (mine()) set({ lines: h.lines, read: h.read, language: h.language, duration: now!.duration || h.duration })
  }, () => {})
  if (!same) {
    void ribbonsOf(storage, folder).then(files => { if (mine()) set({ files: inOrder(files).map(f => f.path) }) }, () => {})
    if (!now.private) {
      const kept = await getPreference(choiceKey(storage, folder)).catch(() => null)
      if (!mine()) return
      choose(readChoice(kept), false)
    }
  }
  await about
  if (mine()) void ask()
}

/** Asked again after something failed. */
export function retry() {
  if (!now || !el) return
  refused = null
  load(el, soundAsk(now.choice, now.language, can), position())
  set({ error: null })
  void run(el)
  void ask()
}

export function choose(next: Partial<Choice>, keep = true) {
  if (!now) return
  const choice = { ...now.choice, ...next }
  if (next.dub) choice.other = next.dub
  refused = null
  set({ choice })
  if (el) { el.playbackRate = choice.speed; el.defaultPlaybackRate = choice.speed }
  if (keep && !now.private) void putPreference(choiceKey(now.storage, now.folder), choice).catch(() => {})
  follow()
  if (keep) void ask()
}

export function toggle() {
  if (!now || !el) return
  if (once) { stopOnce(); void run(el); return }
  if (el.paused) void run(el)
  else el.pause()
}
export function seek(t: number) {
  if (!now || !el) return
  stopOnce()
  // A sound on its way was loading for another place.
  changing++
  coming = null
  el.currentTime = Math.max(0, Math.min(t, (now.duration || Infinity) - 0.5))
  tell()
  follow()
  void ask()
}
export const step = (by: 1 | -1) => { if (now) seek(stepFrom(now.lines, now.read, position(), by)) }
export const again = () => { if (now) { seek(againFrom(now.lines, now.read, position())); if (el?.paused) void run(el) } }

export function next() {
  if (!now) return
  const after = now.files[now.files.indexOf(now.path) + 1]
  if (after) void listenTo(now.storage, after)
}

/** The language a line can be said in once, null where there is none but the one heard. */
export function otherDub(l: Listening): Dub | null {
  const { hear, other } = tongues(l.choice, l.language)
  return hear === 'src' && other !== 'src' && l.state?.dub ? other : null
}

/** Say line *i* in the other language, then go on after it in the one heard. */
export async function sayOnce(i: number) {
  if (!now || !el) return
  const line = now.lines[i]
  const dub = otherDub(now)
  if (!line || (!dub && tongues(now.choice, now.language).hear === 'src')) { if (line) seek(line.a); return }
  seek(line.a)
  el.pause()
  const turn = opened
  const mine = () => turn === opened && now?.aside?.at === i
  set({ aside: { at: i, waiting: !!dub } })
  if (dub) {
    // Made for it if it is not: the server is asked at that line until it is there.
    const until = Date.now() + ASIDE_S * 1000
    for (;;) {
      const s = await voicesState({ url: downloadedFileUrl(key()), position: line.a, playing: true, reading: true, have, ask: writeAsk({ dub, balance: 0, subs: '' }) })
      if (!mine()) return
      if (s?.starts != null && s.starts <= 0 && s.until != null && s.until >= Math.min(line.b, now!.duration || line.b) - 0.1) break
      if (!s?.dub || s.error || Date.now() > until) {
        set({ aside: null, error: `That line could not be said in ${LANGUAGE[dub]}.` })
        void run(el)
        return
      }
      await new Promise(r => window.setTimeout(r, 400))
      if (!mine()) return
    }
    set({ aside: { at: i, waiting: false } })
  }
  const a = new Audio(dub ? voicedUrl(key(), writeAsk({ dub, balance: 0, subs: '' })) : downloadedFileUrl(key()))
  once = a
  a.currentTime = line.a
  a.playbackRate = now.choice.speed
  const goOn = () => {
    if (once !== a) return
    stopOnce()
    if (el) { el.currentTime = line.b; void run(el) }
  }
  const timer = window.setInterval(() => {
    if (once !== a) window.clearInterval(timer)
    else if (a.currentTime >= line.b) { window.clearInterval(timer); goOn() }
  }, 60)
  a.addEventListener('ended', goOn)
  a.addEventListener('error', goOn)
  a.play().catch(goOn)
}
function stopOnce() {
  const was = once
  once = null
  was?.pause()
  if (now?.aside) set({ aside: null })
}

/** Its shape, for a file nobody speaks in: read once. */
export async function askShape() {
  if (!now || now.shape !== null) return
  const turn = opened
  set({ shape: '' })
  const shape = await shapeOf(now.storage, now.path).catch(() => '')
  if (turn === opened) set({ shape })
}

/** The bar's Stop: nothing is listened to any more. */
export function close() {
  save()
  stopOnce()
  opened++
  window.clearTimeout(poll)
  el?.pause()
  el = null
  now = null
  tell()
}

onTaken('listen', () => {
  if (!now) return
  stopOnce()
  el?.pause()
  set({ away: true })
})
if (typeof window !== 'undefined') window.addEventListener('pagehide', save)
