import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  downloadedFileUrl, folderPageUrl, getPreference, heardIn, putPreference, ribbonsOf, runVoicesSetup, shapeOf, voicedUrl, voicesState, withPt,
  type Said, type Span, type VoicesState,
} from './api'
import { LANGUAGE, writeAsk, type Dub } from './aiVoices'
import { folderOf, mediaKey, segments } from './browsePath'
import {
  LISTEN_SOURCE, PLAIN, SPEEDS, againFrom, aiSay, choiceKey, dubbedOf, inOrder, pageAsk, readChoice, sooner, soundAsk, stepFrom,
  lineAt, titleOf, tonguesOf, type AiSay, type Choice, type Dubbed,
} from './listen'
import { askCast } from './castLock'
import { startCastQueue } from './castQueue'
import { onTaken, takeSound } from './oneSound'
import { getCastSession, startCastSession } from './playbackSession'
import { loadPlayerPrefs, savePlayerPrefs } from './playerPrefs'
import { openWhile } from './privateMode'
import { changeSound, onScreens, playThere, screenState, seekThere, sendSound, stopThere, type Screen } from './soundOnTv'
import { fileKey, fileProgress, saveProgress } from './watchState'
import type { PlayableEpisode } from './providers'

// The player of Media's audio files (docs/SPEC-media-listen.md §5 to §7): one
// sound for the app, that goes on when its page is left. The file plays as it
// is; once a dub or a balance is asked, its sound comes from the server, which
// sends the original wherever they are not made yet. Sent to a TV, the page
// stays: its words follow the TV, and its buttons work there.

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
  /** Where it was when the server said so. */
  asked: number
  /** Which lines are heard dubbed, null until the server says. */
  dubbed: Dubbed | null
  choice: Choice
  /** How loud it is all along, for a file nobody speaks in; null until asked. */
  shape: string | null
  /** Why it cannot be played at all. */
  error: string | null
  /** The line being said once in the other language, and whether it is still being made. */
  aside: { at: number; waiting: boolean; dub: Dub | null } | null
  /** Something else took the sound: its bar is put away. */
  away: boolean
  /** The TV or speaker that plays it instead of this device. */
  screen: Screen | null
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

/** Where the TV was when it last said, and when that was: it says so seldom. */
let there = { at: 0, since: 0 }
/** Until then it may still speak of before what it was just asked. */
let unsure = 0
/** Being sent something: it may be gone from what it played. */
let sending = 0
/** The sound it was sent, as `from` for this device. */
let sent = ''
const TV_LAG_MS = 2500

const place = (at: number) => { there = { at, since: performance.now() } }
/** *patch* what is known of the TV, from where it is now. */
function onTv(patch: { playing?: boolean }, at = position()) { place(at); set(patch) }

export const position = (): number => {
  if (!now?.screen) return el?.currentTime ?? 0
  return Math.min(there.at + (now.playing ? (performance.now() - there.since) / 1000 : 0), now.duration || Infinity)
}

/** Seconds of the sound asked for that are here already. */
function bufferedAhead(): number {
  if (!now || now.screen || !el || from === '' || from === OWN) return 0
  const t = el.currentTime
  for (let i = 0; i < el.buffered.length; i++) if (el.buffered.start(i) <= t + 0.1 && el.buffered.end(i) > t) return el.buffered.end(i) - t
  return 0
}
/** What the pills of the next seconds are drawn from. */
export const SOUND = { position, bufferedAhead }

/** What the server last said, its wait counted down to *at*. */
export const stateAt = (l: Listening, at: number): VoicesState | null => l.state && sooner(l.state, at - l.asked, l.screen ? 1 : l.choice.speed)

/** What there is to say at *at* of the voices AI makes of *l*. */
export function sayOf(l: Listening, at: number): AiSay | null {
  const line = l.lines[lineAt(l.lines, at)]
  return aiSay(l, stateAt(l, at), at, !line || tonguesOf(l, line).hear !== 'src')
}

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
  if (!now || !(now.screen ? now.duration : el?.duration)) return
  saved = Date.now()
  saveProgress(episode(now), position(), now.duration || el!.duration)
}

/** An element whose events are heard only while it is the one playing, and here. */
function make(): HTMLAudioElement {
  const a = new Audio()
  a.preload = 'auto'
  const on = (name: string, f: () => void) => a.addEventListener(name, () => { if (a === el && now && !now.screen) f() })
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

// --- wherever it plays -------------------------------------------------------

function goOn() {
  if (!now?.screen) { if (el) void run(el); return }
  unsure = Date.now() + TV_LAG_MS
  onTv({ playing: true })
  playThere(now.screen.on, true)
}
function hold() {
  if (!now?.screen) { el?.pause(); return }
  unsure = Date.now() + TV_LAG_MS
  onTv({ playing: false })
  playThere(now.screen.on, false)
  save()
}
function jump(t: number) {
  if (!now?.screen) { if (el) el.currentTime = t; return }
  unsure = Date.now() + TV_LAG_MS
  onTv({}, t)
  seekThere(now.screen.on, t)
}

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
  if (!now || !el) return
  const ask = soundAsk(now.choice, now.language, can)
  if (now.screen) void changeThere(ask)
  else change(ask)
}

async function ask() {
  window.clearTimeout(poll)
  const at = opened
  if (!now) return
  const { choice } = now
  // Unseen and paused, nobody waits for its words.
  if (!document.hidden || now.playing) {
    const t = now.aside?.waiting ? now.lines[now.aside.at].a : position()
    const asked = pageAsk(now.choice, now.language, can)
    const found = await voicesState({
      url: downloadedFileUrl(key()), position: t, playing: now.playing, reading: true, have,
      ask: writeAsk(now.aside?.waiting ? { dub: now.aside.dub!, balance: asked.balance, subs: '' } : asked),
    })
    if (at !== opened || !now) return
    if (found) {
      const { lines, read, ...state } = found
      can = { dub: found.dub, subtitles: found.subtitles, balance: found.balance }
      if (found.lines_at) have = found.lines_at
      set({ ...(lines && { lines }), ...(read && { read }), ...(found.language && { language: found.language }) })
      // Not what was said of another choice.
      if (!now.aside?.waiting && now.choice === choice) {
        set({ state, asked: t, dubbed: dubbedOf(now.lines, pageAsk(now.choice, now.language, can).dub, state, t, now.dubbed ?? new Map()) })
      }
      follow()
      // Nothing is switched on: there is nothing more to ask.
      if (!found.dub && !found.subtitles && !found.balance) return
    }
  }
  poll = window.setTimeout(ask, POLL_MS)
}

/** Play an audio file, from *at* or from where it stopped. */
export async function listenTo(storage: string, path: string, opts: { at?: number; play?: boolean; private?: boolean; pt?: string } = {}) {
  const already = () => now?.storage === storage && now.path === path
  if (now && already() && el) {
    if (opts.at !== undefined) seek(opts.at)
    if (opts.play !== false && !now.screen && el.paused) void run(el)
    return
  }
  // What plays on a TV is changed there; each private file asks before it goes.
  const screen = now?.screen ?? null
  let pt = opts.pt ?? ''
  if (screen && opts.pt === undefined) {
    const given = await askCast({ url: downloadedFileUrl(mediaKey(storage, path)), name: titleOf(path), tv: screen.device })
    if (given === null || !now || already()) return
    pt = given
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
    playing: false, duration: done?.duration ?? 0, lines: [], read: [], language: null, state: null, asked: at, dubbed: null, shape: null, error: null, aside: null,
    choice: same?.choice ?? PLAIN, away: false, screen,
  }
  // Within the tap that asked for it, or a phone refuses to play.
  refused = null
  el ??= make()
  if (screen) {
    place(at)
    void toScreen(screen, at, pt).catch(() => { if (turn === opened) home('The TV could not play it.') })
  } else {
    load(el, soundAsk(now.choice, null, can), at)
    if (opts.play !== false) void run(el)
  }
  tell()
  const mine = () => turn === opened
  const about = heardIn(storage, path).then(h => {
    if (mine()) set({ lines: h.lines, read: h.read, language: h.language, duration: now!.duration || h.duration })
  }, () => {})
  if (!same) {
    void ribbonsOf(storage, folder).then(files => { if (mine()) { set({ files: inOrder(files).map(f => f.path) }); queue() } }, () => {})
    if (!now.private) {
      const kept = await getPreference(choiceKey(storage, folder)).catch(() => null)
      if (!mine()) return
      choose(readChoice(kept), false)
    }
  }
  await about
  if (mine()) void ask()
}

/** The AI voices are tried again, installed first where that is what failed. */
export function retryVoices() {
  if (now?.state?.setup?.error) void runVoicesSetup().catch(() => {}).then(retry)
  else retry()
}
/** Asked again after something failed. */
export function retry() {
  if (!now || !el) return
  refused = null
  if (now.screen) { set({ error: null }); void changeThere(soundAsk(now.choice, now.language, can), true); return }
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
  set({ choice, ...(keep && next.dub !== undefined && { dubbed: new Map() }) })
  if (el) { el.playbackRate = choice.speed; el.defaultPlaybackRate = choice.speed }
  if (keep && !now.private) void putPreference(choiceKey(now.storage, now.folder), choice).catch(() => {})
  follow()
  if (keep) void ask()
}

export function toggle() {
  if (!now || !el) return
  if (once) { stopOnce(); goOn(); return }
  if (now.screen ? now.playing : !el.paused) hold()
  else goOn()
}
export function seek(t: number) {
  if (!now || !el) return
  stopOnce()
  // A sound on its way was loading for another place.
  changing++
  coming = null
  jump(Math.max(0, Math.min(t, (now.duration || Infinity) - 0.5)))
  tell()
  follow()
  void ask()
}
export const step = (by: 1 | -1) => { if (now) seek(stepFrom(now.lines, now.read, position(), by)) }
export const nudge = (seconds: number) => { if (now) seek(position() + seconds) }
/** The next speed up or down; a TV plays at its own. */
export function faster(by: 1 | -1) {
  const speed = now && !now.screen && SPEEDS[SPEEDS.indexOf(now.choice.speed) + by]
  if (speed) choose({ speed })
}
export const again = () => { if (now) { seek(againFrom(now.lines, now.read, position())); if (now.screen ? !now.playing : el?.paused) goOn() } }

export function next() {
  if (!now) return
  const after = now.files[now.files.indexOf(now.path) + 1]
  if (after) void listenTo(now.storage, after)
}

/** Say line *i* in the other language, then go on after it in the one heard. */
export async function sayOnce(i: number) {
  if (!now || !el) return
  const line = now.lines[i]
  if (!line) return
  const { hear, other } = tonguesOf(now, line)
  const dub = hear === 'src' && other !== 'src' && now.state?.dub ? other : null
  // The original is what is heard, and there is no voice for the other.
  if (!dub && hear === 'src') { seek(line.a); return }
  seek(line.a)
  hold()
  const turn = opened
  const mine = () => turn === opened && now?.aside?.at === i
  set({ aside: { at: i, waiting: !!dub, dub } })
  if (dub) {
    // Made for it if it is not: the server is asked at that line until it is there.
    const until = Date.now() + ASIDE_S * 1000
    for (;;) {
      const s = await voicesState({ url: downloadedFileUrl(key()), position: line.a, playing: true, reading: true, have, ask: writeAsk({ dub, balance: 0, subs: '' }) })
      if (!mine()) return
      if (s?.starts != null && s.starts <= 0 && s.until != null && s.until >= Math.min(line.b, now!.duration || line.b) - 0.1) break
      if (!s?.dub || s.error || Date.now() > until) {
        set({ aside: null, error: `That line could not be said in ${LANGUAGE[dub]}.` })
        goOn()
        return
      }
      await new Promise(r => window.setTimeout(r, 400))
      if (!mine()) return
    }
    set({ aside: { at: i, waiting: false, dub } })
  }
  const a = new Audio(dub ? voicedUrl(key(), writeAsk({ dub, balance: 0, subs: '' })) : downloadedFileUrl(key()))
  once = a
  a.currentTime = line.a
  a.playbackRate = now.choice.speed
  const after = () => {
    if (once !== a) return
    stopOnce()
    if (now) { jump(line.b); goOn() }
  }
  const timer = window.setInterval(() => {
    if (once !== a) window.clearInterval(timer)
    else if (a.currentTime >= line.b) { window.clearInterval(timer); after() }
  }, 60)
  a.addEventListener('ended', after)
  a.addEventListener('error', after)
  a.play().catch(after)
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

// --- on a TV -------------------------------------------------------------------

const samePlace = (media: string) => new URL(media, 'http://here').searchParams.get('path') === key()

/** Send what is listened to there, from *at*. *pt*: the pass of a private file. */
async function toScreen(screen: Screen, at: number, pt: string, onStep?: (text: string) => void) {
  const l = now!
  const turn = opened
  const ask = soundAsk(l.choice, l.language, can)
  const mine = ++sending
  try {
    await sendSound(screen, withPt(downloadedFileUrl(key()), pt), { title: l.title, folder: segments(l.folder).pop() ?? '', ask, at, onStep })
    if (turn !== opened || !now) return
    el?.pause()
    sent = ask
    unsure = Date.now() + TV_LAG_MS
    startCastSession(episode(now), screen.on, screen.device)
    now = { ...now, screen }
    queue()
    onTv({ playing: true }, at)
  } finally {
    if (mine === sending) sending = 0
  }
  // Its choices may have been read meanwhile.
  follow()
}

/** Send it to *screen*; throws why it could not. */
export async function sendTo(screen: Screen, pt: string, onStep?: (text: string) => void) {
  if (!now) return
  stopOnce()
  await toScreen(screen, position(), pt, onStep)
  savePlayerPrefs({ lastTv: { mode: screen.on, udn: screen.udn, name: screen.device } })
  void ask()
}

/** The files after it, for the TV to go on with. */
function queue() {
  const l = now
  if (!l?.screen) return
  const episodes = l.files.map(path => episode({ ...l, path, title: titleOf(path) }))
  startCastQueue({
    episodes, index: l.files.indexOf(l.path), autoplay: true,
    fileUrl: ep => downloadedFileUrl(ep.disk_path!),
    cast: (ep, pt) => listenTo(l.storage, l.files[episodes.indexOf(ep)], { pt }),
  })
}

/** Another sound of the file there: it is loaded again, from the same place. */
async function changeThere(ask: string, again = false) {
  if (!now?.screen || sending || (ask === sent && !again)) return
  const mine = ++sending
  const { on } = now.screen
  sent = ask
  try {
    const at = position()
    const { playing } = now
    await changeSound(on, ask, at)
    unsure = Date.now() + TV_LAG_MS
    if (now?.screen) onTv({ playing: true }, at)
    // Loaded again, it plays.
    if (!playing) hold()
  } catch {
    if (now?.screen) set({ error: 'The TV could not change the sound.' })
  } finally {
    if (mine === sending) sending = 0
  }
  follow()
}

/** The sound comes back to this device, paused where the TV was. */
function home(error: string | null = null) {
  if (!now || !el) return
  const at = position()
  save()
  set({ screen: null, playing: false, error })
  load(el, soundAsk(now.choice, now.language, can), at)
}
/** Go on here instead. */
export function bringBack() {
  if (!now?.screen || !el) return
  const { on } = now.screen
  home()
  void run(el)
  unsure = Date.now() + 2 * TV_LAG_MS
  stopThere(on)
}
/** Stop the TV; the place is kept here. */
export function stopScreen() {
  if (!now?.screen) return
  const { on } = now.screen
  home()
  unsure = Date.now() + 2 * TV_LAG_MS
  stopThere(on)
}

onScreens(() => {
  const l = now
  if (!l || sending) return
  if (!l.screen) { find(l); return }
  const s = screenState(l.screen.on)
  if (!s.connected) { home(); return }
  if (Date.now() < unsure) return
  // It was sent something else, from elsewhere in the app.
  if (s.media && !samePlace(s.media)) { home(); return }
  if (s.stopped) { if (l.playing) onTv({ playing: false }); return }
  if (!l.duration && s.length) set({ duration: s.length })
  const off = s.at - position()
  // A DLNA TV tells whole seconds, a little late: the place is only moved by more.
  const near = l.screen.on === 'dlna' && off > -1.7 && off < 0.6
  if (!near || s.playing !== l.playing) onTv({ playing: s.playing }, near ? undefined : s.at)
})

/** The page was loaded again while a TV plays its file: it is followed again. */
function find(l: Listening) {
  if (l.playing || Date.now() < unsure) return
  for (const on of ['dlna', 'chromecast'] as const) {
    const s = screenState(on)
    if (!s.connected || s.stopped || !s.media || !samePlace(s.media)) continue
    const { lastTv } = loadPlayerPrefs()
    const known = lastTv?.mode === on ? lastTv : null
    const device = getCastSession()?.device ?? known?.name ?? 'the TV'
    sent = soundAsk(l.choice, l.language, can)
    now = { ...l, screen: { on, device, udn: known?.udn } }
    startCastSession(episode(now), on, device)
    queue()
    onTv({ playing: s.playing }, s.at)
    return
  }
}

openWhile(() => !!now?.playing && !now.screen)
onTaken('listen', () => {
  // A TV plays on, whatever is heard here.
  if (!now || now.screen) return
  stopOnce()
  el?.pause()
  set({ away: true })
})
if (typeof window !== 'undefined') window.addEventListener('pagehide', save)
