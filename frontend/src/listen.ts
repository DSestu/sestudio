import { FOLDER_SOURCE, folderPageUrl, type DownloadedFile, type DownloadedTitle, type RibbonFile, type Said, type Span, type VoicesState } from './api'
import { LANGUAGE, voicesPhase, voicesSay, whatOf, writeAsk, type Dub, type VoicesAsk, type VoicesPhase } from './aiVoices'
import { clock, segments } from './browsePath'
import { fileKey, type WatchEntry, type WatchingItem } from './watchState'

// Listening to the audio files of Media (docs/SPEC-media-listen.md): the rules.
// The sound itself is in listenPlayer.ts, the page in components/media/listen/.

/** The `source` of the progress an audio file leaves. */
export const LISTEN_SOURCE = 'listen'
/** Seconds without a word that are shown, with a way past them. */
export const SILENCE = 5
/** Seconds the arrows move by where no line is known. */
export const STEP = 15
/** And those the keys to the left and right do, here and on the seek bar. */
export const NUDGE = 5
/** Voices with a colour of their own; the others share the one after them. */
export const VOICES = 6
/** Points of a ribbon, along the whole of a file: the server's `POINTS`. */
export const POINTS = 300

export type Tongue = 'src' | Dub

/** What a folder is listened to with, remembered for its other files. */
export interface Choice {
  dub: '' | Dub
  balance: number
  /** Both languages are shown, or only the one heard. */
  both: boolean
  /** The one beside the original when that is what plays. */
  other: Dub
  speed: number
}
export const SPEEDS = [0.8, 1, 1.2, 1.5]
export const PLAIN: Choice = { dub: '', balance: 0, both: true, other: 'fr', speed: 1 }

export function readChoice(value: unknown): Choice {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Choice>
  return {
    dub: v.dub === 'fr' || v.dub === 'en' ? v.dub : '',
    balance: typeof v.balance === 'number' ? Math.max(-100, Math.min(100, v.balance)) : 0,
    both: v.both !== false,
    other: v.other === 'en' ? 'en' : 'fr',
    speed: SPEEDS.includes(v.speed as number) ? v.speed! : 1,
  }
}

/** The preference a folder's choice is kept under. */
export const choiceKey = (storage: string, folder: string): `listen:${string}` =>
  `listen:${`${storage} ${folder}`.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(-280)}`

/** The language spoken, where it is one of the two there are voices for. */
export const spokenIn = (language: string | null): Dub | null =>
  language === LANGUAGE.fr ? 'fr' : language === LANGUAGE.en ? 'en' : null

/** What is heard, and what is read beside it. A file already in the language
 *  dubbed in is heard as it is. */
export function tongues(choice: Choice, language: string | null): { hear: Tongue; other: Tongue } {
  const spoken = spokenIn(language)
  if (choice.dub && choice.dub !== spoken) return { hear: choice.dub, other: 'src' }
  return { hear: 'src', other: choice.other === spoken ? (spoken === 'fr' ? 'en' : 'fr') : choice.other }
}

export const said = (line: Said | undefined, tongue: Tongue): string => line?.[tongue] ?? line?.src ?? ''

type Can = Pick<VoicesState, 'dub' | 'subtitles' | 'balance'>
/** What is asked of the sound; '' for the file as it is. */
export function soundAsk(choice: Choice, language: string | null, can: Can | null): string {
  const { hear } = tongues(choice, language)
  return writeAsk({ dub: can?.dub && hear !== 'src' ? hear : '', balance: can?.balance ? choice.balance : 0, subs: '' })
}
/** The same, with the words the page is made of. */
export function pageAsk(choice: Choice, language: string | null, can: Can | null): VoicesAsk {
  const { hear, other } = tongues(choice, language)
  const dub = hear !== 'src' && can?.dub !== false ? hear : ''
  return { dub, balance: can?.balance ? choice.balance : 0, subs: dub ? '' : choice.both ? other : 'src' }
}

/** What is heard of a line, and what is read beside it: a dub that is asked for
 *  and not in what plays leaves the original. *dubbed*: see `dubbedOf`. */
export function tonguesOf({ choice, language, dubbed }: { choice: Choice; language: string | null; dubbed: Dubbed | null }, line: Said): { hear: Tongue; other: Tongue } {
  const asked = tongues(choice, language)
  return asked.hear === 'src' || !dubbed || dubbed.get(line.a) ? asked : { hear: 'src', other: asked.hear }
}

/** By the second each line starts at: whether the dub says it, or did. */
export type Dubbed = ReadonlyMap<number, boolean>
/** Which of *lines* are heard dubbed, as the server tells at *at*. What it no
 *  longer speaks of stays as it *was*. */
export function dubbedOf(lines: Said[], dub: '' | Dub, state: VoicesState, at: number, was: Dubbed): Dubbed {
  const out = new Map<number, boolean>()
  if (dub) {
    const phase = voicesPhase({ dub, balance: 0, subs: '' }, state, at)
    const plays = phase === 'on' || phase === 'done'
    const from = plays ? at : phase === 'wait' ? at + state.starts! : Infinity
    for (const { a } of lines) {
      const told = state.speech?.find(p => Math.abs(p.a - a) < 0.06)
      out.set(a, told?.dub ? !told.late : a > at ? a >= from - 0.05 : !told && (was.get(a) ?? plays))
    }
  }
  return out.size === was.size && [...out].every(([a, on]) => was.get(a) === on) ? was : out
}

/** The line being said at *t*, or the last one said while nobody speaks; -1 before any. */
export const lineAt = (lines: Said[], t: number): number => lines.findLastIndex(l => l.a <= t + 0.05)

/** The seconds between *a* and *b* that were listened to. */
const heardIn = (read: Span[], a: number, b: number): number =>
  read.reduce((sum, [x, y]) => sum + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0)
const isRead = (read: Span[], t: number) => read.some(([a, b]) => a <= t + 0.05 && t < b)

/** Where an arrow goes from *t*: to a line, or 15 s away where none is known. */
export function stepFrom(lines: Said[], read: Span[], t: number, by: 1 | -1): number {
  const k = lineAt(lines, t)
  if (by > 0) {
    const next = lines[k + 1]
    // What was not read yet may hold lines before the next one known.
    return next && heardIn(read, t, next.a) > next.a - t - 1 ? next.a : Math.min(t + STEP, next?.a ?? Infinity)
  }
  if (!isRead(read, t) && !(lines[k] && t < lines[k].b)) return Math.max(0, t - STEP)
  // Past a line's end, the one before is the line just said.
  const back = lines[k] && t > lines[k].b + 0.5 ? k : k - 1
  return lines[back]?.a ?? 0
}

/** What is said again: the line at *t*, or the last 15 s where none is known. */
export function againFrom(lines: Said[], read: Span[], t: number): number {
  const line = lines[lineAt(lines, t)]
  return line && (t < line.b || isRead(read, t)) ? line.a : Math.max(0, t - STEP)
}

export type Row =
  | { kind: 'line'; a: number; b: number; line: Said; hear: Tongue; other: Tongue }
  | { kind: 'silence' | 'unread'; a: number; b: number }

/** The lines, with the silences between them and the parts not read yet. *of*:
 *  what is heard of a line, and read beside it. */
export function rowsOf(lines: Said[], read: Span[], duration: number, of: (line: Said) => { hear: Tongue; other: Tongue }): Row[] {
  const rows: Row[] = []
  const between = (a: number, b: number) => {
    if (b - a < SILENCE) return
    if (heardIn(read, a, b) > b - a - 1) rows.push({ kind: 'silence', a, b })
    else rows.push({ kind: 'unread', a, b })
  }
  let end = 0
  for (const line of lines) {
    between(end, line.a)
    rows.push({ kind: 'line', a: line.a, b: line.b, line, ...of(line) })
    end = Math.max(end, line.b)
  }
  if (duration) between(end, duration)
  return rows
}

export const rowAt = (rows: Row[], t: number): number => Math.max(0, rows.findLastIndex(r => r.a <= t + 0.05))

/** Each voice's colour, by the number it was given: in the order they are heard. */
export function coloursOf(lines: Said[]): Map<number, number> {
  const out = new Map<number, number>()
  let next = 0
  for (const { who } of lines) if (!out.has(who)) out.set(who, who < VOICES ? next++ : VOICES)
  return out
}

/** How much of each part of the file each colour speaks, 0 to 1. */
export function bandsOf(lines: Said[], duration: number): number[][] {
  const colours = coloursOf(lines)
  const bands: number[][] = []
  if (!duration) return bands
  const size = duration / POINTS
  for (const l of lines) {
    const band = (bands[colours.get(l.who)!] ??= new Array(POINTS).fill(0))
    for (let i = Math.max(0, Math.floor(l.a / size)); i < POINTS && i * size < l.b; i++) {
      band[i] = Math.min(1, band[i] + (Math.min(l.b, (i + 1) * size) - Math.max(l.a, i * size)) / size)
    }
  }
  return Array.from(bands, b => b ?? new Array(POINTS).fill(0))
}
export const bandsIn = (file: Pick<RibbonFile, 'voices'>): number[][] => file.voices.map(levels)
export const levels = (digits: string): number[] => Array.from(digits, d => Number(d) / 9)

/** What the page is: its lines, its first opening, or the shape of its sound. */
export type Shown = 'waiting' | 'first' | 'lines' | 'silent' | 'off'
export function shownOf({ state, lines, read, duration }: {
  state: (Can & Pick<VoicesState, 'done' | 'setup' | 'error'>) | null
  lines: Said[]
  read: Span[]
  duration: number
}): Shown {
  if (state && !state.dub && !state.subtitles) return 'off'
  if (lines.length) return 'lines'
  if (!state) return 'waiting'
  if (state.error || state.setup?.error) return 'off'
  return read.length && (state.done || heardIn(read, 0, duration || Infinity) > 0) ? 'silent' : 'first'
}

/** *state* a little later: heard *moved* seconds ago, at *speed*. Its wait is
 *  counted down between two answers, and only the server ends it. */
export const sooner = (state: VoicesState, moved: number, speed: number): VoicesState =>
  state.starts == null || state.starts <= 1 ? state
    // Further than two answers apart, it is another place.
    : { ...state, starts: Math.max(1.01, (state.starts - (moved > 0 && moved < 8 ? moved : 0)) / speed) }

export interface AiSay {
  /** `next`: made, but the line being said went out without. */
  kind: VoicesPhase | 'next'
  tone: 'ai' | 'made' | 'warn'
  title: string
  line: string
  /** What the one button does. */
  fix: 'slower' | 'retry' | null
}
/** What the page says of the voices AI makes, null while none are asked for
 *  (docs/SPEC-listen-ai-state.md). *heard*: whether they say the line at *at*. */
export function aiSay({ choice, language, screen }: { choice: Choice; language: string | null; screen: unknown }, state: VoicesState | null, at: number, heard: boolean): AiSay | null {
  const ask = { ...pageAsk(choice, language, state), subs: '' as const }
  const kind = voicesPhase(ask, state, at)
  if (!state || kind === 'none' || kind === 'refused') return null
  const said = voicesSay(ask, state, at)
  if (kind === 'broken' || kind === 'error') return { kind, tone: 'warn', title: said!.title, line: 'You hear the original.', fix: 'retry' }
  if (said) return { kind, tone: said.tone, title: said.title, line: said.line, fix: kind === 'behind' && choice.speed > 1 && !screen ? 'slower' : null }
  if (ask.dub && !heard) return { kind: 'next', tone: 'ai', title: `${whatOf(ask)} from the next line`, line: 'Original voices until then.', fix: null }
  const ahead = Math.round(state.until! - at)
  return { kind, tone: 'made', title: whatOf(ask), line: kind === 'done' ? 'Ready to the end.' : ahead < 100 ? `Made ${ahead} s ahead.` : `Made up to ${clock(state.until!)}.`, fix: null }
}

/** How far the words are, in one line. */
export function readyLine(choice: Choice, language: string | null, state: VoicesState | null, at: number): string {
  if (!state || (!state.dub && !state.subtitles)) return ''
  switch (voicesPhase(pageAsk(choice, language, state), state, at)) {
    case 'broken': return 'AI voices could not be installed'
    case 'setup': return `AI voices are being installed${state.setup!.progress != null ? `, ${Math.round(state.setup!.progress * 100)}%` : ''}`
    case 'error': return 'Reading stopped: the original plays'
    case 'done': return 'Read to the end'
    case 'coming': return 'The words are on their way'
    case 'wait': return `The words in about ${Math.ceil(state.starts!)} s`
    case 'behind': return 'The words fell behind'
    case 'on': return `Read up to ${clock(state.until!)}`
    default: return ''
  }
}

export const titleOf = (path: string): string => path.split('/').pop()!.replace(/\.[^.]+$/, '')
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const inOrder = <T extends { path: string }>(files: T[]): T[] => [...files].sort((x, y) => natural.compare(x.path, y.path))

/** The file a `file|storage|path` key is of. */
export function fileOf(key: string | undefined): { storage: string; path: string } | null {
  const found = key && /^file\|([^|]*)\|(.+)$/s.exec(key)
  return found ? { storage: found[1], path: found[2] } : null
}

/** Where in its storage an episode of a folder is: what it is opened by, since its number moves. */
export const folderFileOf = (ep: { source?: string; file_key?: string }): string | undefined =>
  ep.source === FOLDER_SOURCE ? fileOf(ep.file_key)?.path : undefined

/** The file last played in the folder a progress row stands for. */
export function lastPlayed(folderUrl: string, entries: Iterable<WatchEntry>): { storage: string; path: string } | null {
  let last: WatchEntry | null = null
  for (const e of entries) {
    if (e.source === LISTEN_SOURCE && e.page_url === folderUrl && e.updatedAt > (last?.updatedAt ?? 0)) last = e
  }
  return fileOf(last?.file_key)
}

/** Whether a file was read to its end. */
export const readWhole = (f: Pick<RibbonFile, 'read' | 'duration'>): boolean =>
  f.read.length > 0 && heardIn(f.read, 0, f.duration || Infinity) >= f.duration - 2

/** What a folder opens on: the file it stopped in, the one after a file heard to
 *  its end, or its first. */
export interface Opening { path: string; kind: 'start' | 'resume' | 'next'; at: number }
export function openingOf(paths: string[], progressOf: (path: string) => WatchEntry | undefined): Opening | null {
  if (!paths.length) return null
  const seen = paths.map(progressOf)
  let last = -1
  seen.forEach((e, i) => { if (e && e.updatedAt > (seen[last]?.updatedAt ?? 0)) last = i })
  if (last < 0) return { path: paths[0], kind: 'start', at: 0 }
  const i = seen[last]!.watched ? seen.findIndex((e, k) => k > last && !e?.watched) : last
  if (i < 0) return { path: paths[0], kind: 'start', at: 0 } // all heard: once more from the top
  const at = seen[i]?.position ?? 0
  return at > 0 ? { path: paths[i], kind: 'resume', at } : { path: paths[i], kind: 'next', at: 0 }
}

/** A folder of audio, as Watch shows it (docs/SPEC-media-listen.md §11). */
export interface AudioFolder {
  key: string
  storage: string
  /** From the storage's top. */
  path: string
  /** '' for files loose at the top. */
  name: string
  files: DownloadedFile[]
  mtime: number
  private: boolean
}
type Watched = Record<string, WatchEntry>
const entryOf = (f: DownloadedFile, watched: Watched): WatchEntry | undefined => watched[fileKey(f.storage ?? 'local', f.rel ?? f.path)]

/** A folder of songs is Music's: shorter than this on average, it stays out of Listen. */
const TALK = 600

/** The folders of audio to listen to, the last added first. */
export function audioFolders(titles: DownloadedTitle[], watched: Watched): AudioFolder[] {
  const all = new Map<string, AudioFolder>()
  for (const t of titles) {
    for (const f of t.files) {
      if (f.kind !== 'audio') continue
      const storage = f.storage ?? 'local', path = segments(f.rel ?? f.path).slice(0, -1).join('/')
      const key = folderPageUrl(storage, path)
      const folder = all.get(key) ?? { key, storage, path, name: segments(path).pop() ?? '', files: [], mtime: 0, private: !!t.private }
      folder.files.push(f)
      folder.mtime = Math.max(folder.mtime, f.mtime)
      all.set(key, folder)
    }
  }
  const talk = ({ files }: AudioFolder) => {
    const known = files.filter(f => f.duration)
    return known.length > 0 && known.reduce((n, f) => n + f.duration!, 0) / known.length >= TALK
  }
  return [...all.values()].filter(f => talk(f) || f.files.some(x => entryOf(x, watched))).sort((a, b) => b.mtime - a.mtime)
}

/** Where a folder opens, and when it was last listened to: 0 when it never was. */
export function goingOn(folder: AudioFolder, watched: Watched): Opening & { last: number } {
  const seen = new Map(folder.files.map(f => [f.rel ?? f.path, entryOf(f, watched)]))
  const entries = [...seen.values()].filter(e => e !== undefined)
  const last = Math.max(0, ...entries.map(e => e.updatedAt))
  const paths = inOrder([...seen.keys()].map(path => ({ path }))).map(f => f.path)
  // What was taken off the Watching list stays off, until it is listened to again.
  return { ...openingOf(paths, p => seen.get(p))!, last: last > Math.max(0, ...entries.map(e => e.dismissedAt ?? 0)) ? last : 0 }
}
/** What Continue holds of audio: stopped halfway, or the file after one heard to its end. */
export const goingFolders = (folders: AudioFolder[], watched: Watched) =>
  folders.map(folder => ({ folder, ...goingOn(folder, watched) })).filter(g => g.last && g.kind !== 'start')

/** *items* with the folders whose next file is not started: the files know it, not the list. */
export function withNextHeard(items: WatchingItem[], folders: AudioFolder[], watched: Watched): WatchingItem[] {
  const next = goingFolders(folders, watched).filter(g => g.kind === 'next' && !items.some(i => i.page_url === g.folder.key))
  return [...items, ...next.map(({ folder, path, last }): WatchingItem => ({
    series: folder.name || titleOf(path), season: 0, poster_url: '', page_url: folder.key, lang: '', source: LISTEN_SOURCE,
    resume: { number: 0, title: titleOf(path), position: 0, duration: 0 }, isNextUp: true, file_key: fileKey(folder.storage, path),
    watchedCount: 0, updatedAt: last,
  }))].sort((a, b) => b.updatedAt - a.updatedAt)
}

/** The file whose ribbon stands for its folder: the one to go on with, else the first read. */
export const pictured = (files: RibbonFile[], path: string): RibbonFile | undefined =>
  files.find(f => f.path === path && f.read.length) ?? inOrder(files).find(f => f.read.length)

/** "9 h 52", "47 min". */
export function long(seconds: number): string {
  const m = Math.round(seconds / 60)
  return m < 60 ? `${Math.max(1, m)} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

/** *text* without capitals nor accents, as the server compares it, and where each of its letters was. */
function folded(text: string): { text: string; from: number[] } {
  let out = ''
  const from: number[] = []
  let at = 0
  for (const c of text) {
    for (const f of c.replace('\u2019', "'").normalize('NFKD').replace(/[\u0300-\u036f\u3099\u309a]/g, '').toLowerCase()) { out += f; from.push(at) }
    at += c.length
  }
  return { text: out, from: [...from, at] }
}

/** Where *q* is in *text*: before it, it, and after it; null when it is not there. */
export function markIn(text: string, q: string): [string, string, string] | null {
  const want = folded(q).text.split(/\s+/).filter(Boolean).join(' ')
  const { text: plain, from } = folded(text)
  const i = want ? plain.indexOf(want) : -1
  if (i < 0) return null
  const a = from[i], b = from[i + want.length]
  return [text.slice(0, a), text.slice(a, b), text.slice(b)]
}
