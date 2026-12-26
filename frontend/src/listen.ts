import { type RibbonFile, type Said, type Span, type VoicesState } from './api'
import { LANGUAGE, voicesPhase, writeAsk, type Dub, type VoicesAsk } from './aiVoices'
import { clock } from './browsePath'
import type { WatchEntry } from './watchState'

// Listening to the audio files of Media (docs/SPEC-media-listen.md): the rules.
// The sound itself is in listenPlayer.ts, the page in components/media/listen/.

/** The `source` of the progress an audio file leaves. */
export const LISTEN_SOURCE = 'listen'
/** Seconds without a word that are shown, with a way past them. */
export const SILENCE = 5
/** Seconds the arrows move by where no line is known. */
export const STEP = 15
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
  | { kind: 'line'; a: number; b: number; line: Said }
  | { kind: 'silence' | 'unread'; a: number; b: number }

/** The lines, with the silences between them and the parts not read yet. */
export function rowsOf(lines: Said[], read: Span[], duration: number): Row[] {
  const rows: Row[] = []
  const between = (a: number, b: number) => {
    if (b - a < SILENCE) return
    if (heardIn(read, a, b) > b - a - 1) rows.push({ kind: 'silence', a, b })
    else rows.push({ kind: 'unread', a, b })
  }
  let end = 0
  for (const line of lines) {
    between(end, line.a)
    rows.push({ kind: 'line', a: line.a, b: line.b, line })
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

/** How far the words or the voices are, in one line. */
export function readyLine(choice: Choice, language: string | null, state: VoicesState | null, at: number): string {
  if (!state || (!state.dub && !state.subtitles && !state.balance)) return ''
  const ask = pageAsk(choice, language, state)
  const heard = ask.dub !== '' || ask.balance !== 0
  const what = ask.dub ? LANGUAGE[ask.dub] : ask.balance ? 'The balance' : ''
  switch (voicesPhase(ask, state, at)) {
    case 'broken': return 'AI voices could not be installed'
    case 'setup': return `AI voices are being installed${state.setup!.progress != null ? `, ${Math.round(state.setup!.progress * 100)}%` : ''}`
    case 'error': return `${heard ? `${what} stopped` : 'Reading stopped'}: the original plays`
    case 'done': return heard ? `${what} ready to the end` : 'Read to the end'
    case 'coming': return heard ? `${what} is on its way` : 'The words are on their way'
    case 'wait': return `${heard ? what : 'The words'} in about ${Math.ceil(state.starts!)} s`
    case 'behind': return heard ? `${what} fell behind: the original plays until it is ready` : 'The words fell behind'
    case 'on': return `${heard ? `${what} ready` : 'Read'} up to ${clock(state.until!)}`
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

/** The file last played in the folder a progress row stands for. */
export function lastPlayed(folderUrl: string, entries: Iterable<WatchEntry>): { storage: string; path: string } | null {
  let last: WatchEntry | null = null
  for (const e of entries) {
    if (e.source === LISTEN_SOURCE && e.page_url === folderUrl && e.updatedAt > (last?.updatedAt ?? 0)) last = e
  }
  return fileOf(last?.file_key)
}
