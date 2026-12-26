import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { getPreference, heardIn, ribbonsOf, type Heard, type PreparePart, type RibbonFile } from '../../../api'
import { clock } from '../../../browsePath'
import {
  PLAIN, VOICES, bandsIn, bandsOf, choiceKey, coloursOf, inOrder, lineAt, long, openingOf, readChoice, readWhole, said, titleOf, tongues,
} from '../../../listen'
import { listenTo, seek, showHere, toggle, usePlace, useListening } from '../../../listenPlayer'
import { count } from '../../../mediaItems'
import { useVoicesSetup } from '../../../useAiSetup'
import { matchKey } from '../../../topMatch'
import { useMedia } from '../../../useMedia'
import { useRowPress } from '../../../useRowPress'
import { fileKey, useWatchState } from '../../../watchState'
import EmptyState from '../../EmptyState'
import { AI_ICON, type MenuExtra } from '../../storage/TransferMenu'
import { colourOf } from './draw'
import Found from './Found'
import { Icon, IconButton, PlayButton } from './icons'
import PrepareSheet from './PrepareSheet'
import Ribbon from './Ribbon'

const NONE: PreparePart[] = []
const FILES_ICON = 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01'
/** How often a folder is read again while its files are being listened to. */
const AGAIN_MS = 10_000

/**
 * A folder of audio (docs/SPEC-media-listen.md §4): the sentence where it stopped,
 * large, with Play under it; then each other file as its ribbon.
 */
export default function ListenFolder({ storage, path, name, folders, isPrivate, named = '', onBack, onFolder, onOpen, onManage, onQueued, menu }: {
  storage: string
  /** The folder, from the storage's top. */
  path: string
  name: string
  folders: string[]
  isPrivate: boolean
  /** Only the files named so. */
  named?: string
  onBack: () => void
  onFolder: (name: string) => void
  /** Open a file's page, playing from *at* or from where it stopped. */
  onOpen: (path: string, at?: number) => void
  /** Show the usual list, with a file picked in it. */
  onManage: (path?: string) => void
  /** Files were sent to be prepared. */
  onQueued: () => void
  /** The folder's menu, with these first. */
  menu: (extra: MenuExtra[]) => ReactNode
}) {
  const progress = useWatchState()
  const playing = useListening()
  const here = playing?.storage === storage && playing.folder === path ? playing : null
  const [setup] = useVoicesSetup()
  const parts = setup?.parts ?? NONE

  // What was heard of each file, read again while there is more to come.
  const [files, setFiles] = useState<RibbonFile[] | 'failed' | null>(null)
  const [queued, setQueued] = useState(false)
  const known = Array.isArray(files) ? files : null
  const unread = known?.filter(f => !readWhole(f)) ?? []
  const fresh = known?.filter(f => !f.read.length).length ?? 0
  const again = unread.length > 0 && (queued || !!here?.playing)
  useEffect(() => {
    let gone = false
    const read = () => ribbonsOf(storage, path).then(
      f => { if (!gone) setFiles(inOrder(f)) },
      () => { if (!gone) setFiles(prev => prev ?? 'failed') },
    )
    void read()
    const timer = again ? window.setInterval(() => { if (!document.hidden) void read() }, AGAIN_MS) : 0
    return () => { gone = true; window.clearInterval(timer) }
  }, [storage, path, again])

  // How the folder is listened to, for the language of its sentence.
  const [kept, setKept] = useState(PLAIN)
  useEffect(() => {
    if (isPrivate) return
    let gone = false
    getPreference(choiceKey(storage, path)).then(v => { if (!gone) setKept(readChoice(v)) }, () => {})
    return () => { gone = true }
  }, [storage, path, isPrivate])
  const choice = here?.choice ?? kept

  const [q, setQ] = useState('')
  const [finding, setFinding] = useState(false)
  const [preparing, setPreparing] = useState<{ paths?: string[] } | null>(null)
  const wide = useMedia('(min-width: 768px)')
  const want = matchKey(named)
  const has = (n: string) => !want || matchKey(n).includes(want)
  const looking = q.trim().length > 1

  const paths = known?.map(f => f.path) ?? []
  const progressOf = (p: string) => progress[fileKey(storage, p)]
  const opening = here ? { path: here.path, kind: 'resume' as const, at: 0 } : openingOf(paths, progressOf)
  const lengthOf = (f: RibbonFile) => f.duration || progressOf(f.path)?.duration || 0
  const total = known?.every(lengthOf) ? known.reduce((n, f) => n + lengthOf(f), 0) : 0
  const canPrepare = parts.length > 0 && unread.length > 0

  const extra: MenuExtra[] = [
    ...(parts.length && known?.length ? [canPrepare
      ? { label: `Prepare ${count(unread.length, 'file')}…`, icon: AI_ICON, onClick: () => setPreparing({ paths: unread.map(f => f.path) }), className: 'md:hidden' }
      : { label: 'Prepare…', icon: AI_ICON, onClick: () => setPreparing({}) }] : []),
    { label: 'Manage files', icon: FILES_ICON, onClick: () => onManage() },
  ]
  const prepareButton = canPrepare && (
    <button type="button" onClick={() => setPreparing({ paths: unread.map(f => f.path) })} className="btn btn-sm max-md:h-11">Prepare {count(unread.length, 'file')}</button>
  )
  const find = (
    <label className="flex h-11 items-center gap-2.5 rounded-xl bg-base-200 px-3.5 text-sm focus-within:shadow-[inset_0_0_0_2px_var(--color-primary)] md:h-9 md:w-64">
      <svg className="size-4 shrink-0 text-base-content/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M21 21l-4.350-4.350M17 11a6 6 0 11-12 0 6 6 0 0112 0z" /></svg>
      <input
        type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find what is said" aria-label="Find what is said" autoFocus={finding}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setQ(''); setFinding(false) } }}
        className="min-w-0 flex-1 bg-transparent placeholder:text-base-content/70 max-md:text-base focus:outline-none"
      />
    </label>
  )

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <IconButton name="back" label="Back" onClick={onBack} className="-ml-2.5" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg/6 font-semibold tracking-tight">{name}</h2>
          <p className="truncate text-xs text-base-content/75 tabular-nums">
            {known && [count(known.length, 'file'), total ? long(total) : '', fresh ? `${fresh} not read yet` : ''].filter(Boolean).join(' · ')}
          </p>
        </div>
        {wide ? find : (
          <button type="button" aria-label="Find what is said" aria-expanded={finding} onClick={() => { setFinding(!finding); setQ('') }} className="grid size-11 place-items-center rounded-xl hover:bg-white/8">
            <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden="true"><path d={finding ? 'M6 6l12 12M18 6L6 18' : 'M21 21l-4.350-4.350M17 11a6 6 0 11-12 0 6 6 0 0112 0z'} /></svg>
          </button>
        )}
        <div className="max-md:hidden">{prepareButton}</div>
        {menu(extra)}
        {!wide && finding && <div className="basis-full">{find}</div>}
      </div>

      {looking ? (
        <Found storage={storage} folder={path} q={q} hear={tongues(choice, null).hear} onGo={onOpen} prepare={prepareButton} />
      ) : files === 'failed' ? (
        <EmptyState title="Could not read this folder" message="The storage did not answer. Try again in a moment." action={{ label: 'Show the files', onClick: () => onManage() }} />
      ) : !known ? (
        <p role="status" className="py-16 text-center text-sm text-base-content/60"><span className="loading loading-spinner loading-sm mr-2 align-middle" />Opening</p>
      ) : (
        <>
          {opening && !want && (
            <Hero
              key={opening.path} storage={storage} opening={opening} choice={choice} isPrivate={isPrivate}
              file={known.find(f => f.path === opening.path) ?? { path: opening.path, duration: 0, language: null, read: [], voices: [] }}
              length={progressOf(opening.path)?.duration ?? 0} onOpen={() => onOpen(opening.path)}
            />
          )}
          <ul className="flex flex-col">
            {folders.filter(has).map(f => (
              <li key={f}>
                <button type="button" onClick={() => onFolder(f)} className="flex min-h-13 w-full items-center gap-3 rounded-2xl px-3.5 text-left text-[15px] hover:bg-base-200">
                  <svg className="size-5 shrink-0 text-base-content/70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" aria-hidden="true"><path d="M4 7v10a2 2 0 002 2h12a2 2 0 002-2V9a2 2 0 00-2-2h-6L10 5H6a2 2 0 00-2 2z" /></svg>
                  <span className="truncate">{f}</span>
                </button>
              </li>
            ))}
            {known.filter(f => (want ? has(titleOf(f.path)) : f.path !== opening?.path)).map(f => (
              <Row key={f.path} storage={storage} file={f} length={lengthOf(f)} entry={progressOf(f.path)} hear={tongues(choice, f.language).hear} wide={wide} onOpen={() => onOpen(f.path)} onHold={() => onManage(f.path)} />
            ))}
          </ul>
        </>
      )}
      {preparing && (
        <PrepareSheet
          of={{ storage, folder: path, paths: preparing.paths, private: isPrivate, choice }} parts={parts}
          onQueued={() => { setQueued(true); onQueued() }} onClose={() => setPreparing(null)}
        />
      )}
    </div>
  )
}

/** What was heard of a file: from the player while it is the one playing. */
function useWords(storage: string, path: string, wanted: boolean): Heard | null {
  const [words, setWords] = useState<Heard | null>(null)
  useEffect(() => {
    if (!wanted) return
    let gone = false
    heardIn(storage, path).then(h => { if (!gone) setWords(h) }, () => {})
    return () => { gone = true }
  }, [storage, path, wanted])
  return words
}

/** The file it opens on: the last sentence heard, and Play. */
function Hero({ storage, opening, choice, isPrivate, file, length, onOpen }: {
  storage: string
  opening: { path: string; kind: 'start' | 'resume' | 'next'; at: number }
  choice: ReturnType<typeof readChoice>
  isPrivate: boolean
  file: RibbonFile
  length: number
  onOpen: () => void
}) {
  const playing = useListening()
  const now = playing?.storage === storage && playing.path === opening.path ? playing : null
  const place = usePlace()
  const kept = useWords(storage, opening.path, file.read.length > 0 && !now)
  const lines = now?.lines ?? kept?.lines
  const read = now?.read ?? file.read
  const duration = now?.duration || file.duration || length
  const at = now ? place : opening.at
  const spoken = now?.lines
  const bands = useMemo(() => (spoken?.length ? bandsOf(spoken, duration) : bandsIn(file)), [spoken, duration, file])
  const colours = useMemo(() => coloursOf(lines ?? []), [lines])
  const line = lines?.[Math.max(0, lineAt(lines, at))]
  const { hear } = tongues(choice, now?.language ?? file.language)
  const title = titleOf(opening.path)
  const wide = useMedia('(min-width: 768px)')

  // The bar at the bottom would say the same twice while this is on screen.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!now || !box.current) return
    const seen = new IntersectionObserver(([e]) => showHere(e.isIntersecting))
    seen.observe(box.current)
    return () => { seen.disconnect(); showHere(false) }
  }, [!now]) // eslint-disable-line react-hooks/exhaustive-deps

  const ribbon = (
    <Ribbon
      bands={bands} read={read} duration={duration} at={at} dim={at > 0} label={`Place in ${title}`} className="h-14 md:h-18"
      onSeek={t => (now ? seek(t) : void listenTo(storage, opening.path, { at: t, private: isPrivate }))}
      preview={t => <Preview words={now ?? kept} read={read} t={t} hear={hear} />}
    />
  )
  return (
    <div ref={box} className="px-3.5 pt-3 pb-5">
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={`Open ${title}`}>
        <span
          className="listen-said flex min-h-[5em] items-end text-[28px]/[1.24] md:min-h-[2.500em] md:max-w-[21em] md:text-[36px]"
          style={{ '--c': line ? colourOf(colours.get(line.who) ?? 0) : '#fff' } as CSSProperties}
        >
          <span className="line-clamp-5 text-balance md:line-clamp-4">{said(line, hear) || title}</span>
        </span>
      </button>
      <div className="mt-4.5 flex items-center gap-4">
        <PlayButton playing={!!now?.playing} className="size-14" onClick={() => (now ? toggle() : void listenTo(storage, opening.path, { private: isPrivate }))} />
        <div className="min-w-0 shrink md:max-w-72">
          <p className="truncate text-[15px] font-semibold tracking-tight">
            {now?.playing ? title : opening.kind === 'next' ? `Next: ${title}` : opening.kind === 'start' ? 'Start listening' : 'Go on where you stopped'}
          </p>
          <p className="truncate text-[13px] text-base-content/75 tabular-nums">
            {!now?.playing && opening.kind !== 'next' && line && `${title} · `}{at > 0 ? `${clock(at)} of ${clock(duration)}` : duration ? clock(duration) : 'Not read yet'}
          </p>
        </div>
        {wide && <div className="min-w-0 flex-1 pl-3.5">{ribbon}</div>}
      </div>
      {!wide && <div className="mt-4">{ribbon}</div>}
    </div>
  )
}

/** One of the other files. */
function Row({ storage, file, length, entry, hear, wide, onOpen, onHold }: {
  storage: string
  file: RibbonFile
  length: number
  entry?: { position: number; duration: number; watched?: boolean }
  hear: ReturnType<typeof tongues>['hear']
  wide: boolean
  onOpen: () => void
  onHold: () => void
}) {
  const [touched, setTouched] = useState(false)
  const words = useWords(storage, file.path, touched && file.read.length > 0)
  const bands = useMemo(() => bandsIn(file), [file])
  const press = useRowPress({ canPick: true, selecting: false, tick: false, wide, onSelecting: onHold, onPick: () => {}, onOpen })
  const title = titleOf(file.path)
  const isRead = file.read.length > 0
  const going = !!entry && !entry.watched && entry.position > 0
  return (
    <li>
      <button
        type="button" {...press}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-2xl px-3.5 py-2 text-left select-none hover:bg-base-200 md:grid-cols-[13.750rem_minmax(0,1fr)_3.500rem] md:gap-x-5.5 md:py-1"
      >
        <span className={`truncate text-[15px] ${isRead ? '' : 'text-base-content/75'}`}>{title}</span>
        <span className="flex items-center justify-end gap-1.5 text-[13px] text-base-content/75 tabular-nums md:order-last">
          {entry?.watched && <Icon name="heard" className="size-3.5 text-primary" />}
          {entry?.watched && <span className="sr-only">Heard</span>}
          {length ? clock(length) : ''}
        </span>
        {/* A finger along it reads it: holding there picks nothing. */}
        <span className="relative max-md:col-span-2" onPointerEnter={() => setTouched(true)} onPointerDown={e => { setTouched(true); e.stopPropagation() }}>
          <Ribbon
            bands={bands} read={file.read} duration={length} at={going ? entry.position : undefined} dim={going}
            label={isRead ? `Who speaks in ${title}` : `${title}, not read yet`} className={isRead ? 'h-11.5 md:h-14.5' : 'h-7 md:h-9'}
            preview={isRead ? t => <Preview words={words} read={file.read} t={t} hear={hear} /> : undefined}
          />
          {!isRead && <span aria-hidden="true" className="absolute inset-y-0 left-0 flex items-center bg-base-100 pr-3 text-xs text-base-content/70">Not read yet</span>}
        </span>
      </button>
    </li>
  )
}

/** What is said at *t* of a file. */
function Preview({ words, read, t, hear }: { words: Pick<Heard, 'lines'> | null; read: Heard['read']; t: number; hear: ReturnType<typeof tongues>['hear'] }) {
  if (!read.some(([a, b]) => a <= t && t <= b)) return <span className="text-base-content/70">Not read yet</span>
  if (!words) return <span className="text-base-content/70">…</span>
  const i = lineAt(words.lines, t), line = words.lines[i]
  if (!line || t > line.b + 1) return <span className="text-base-content/70">Nobody speaks</span>
  const rank = coloursOf(words.lines).get(line.who) ?? VOICES
  return <span className="text-[color-mix(in_srgb,var(--c)_30%,#fff)]" style={{ '--c': colourOf(rank) } as CSSProperties}>{said(line, hear)}</span>
}
