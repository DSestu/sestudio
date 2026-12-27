import { useEffect, useEffectEvent, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { LANGUAGE } from '../aiVoices'
import { segments } from '../browsePath'
import { playNext, useLockedNext } from '../castQueue'
import { covered } from '../covered'
import { bandsOf, coloursOf, levels, lineAt, rowsOf, shownOf, tongues, tonguesOf, type Shown } from '../listen'
import {
  again, askShape, listenTo, listening, retryVoices, sayOf, sayOnce, seek, step, toggle, usePlace, useListening, type Listening,
} from '../listenPlayer'
import { colourOf } from '../components/media/listen/draw'
import Dock from '../components/media/listen/Dock'
import { IconButton } from '../components/media/listen/icons'
import PrepareSheet from '../components/media/listen/PrepareSheet'
import ReadAlong from '../components/media/listen/ReadAlong'
import Ribbon from '../components/media/listen/Ribbon'
import SendMenu from '../components/media/listen/SendMenu'
import { replaceParams, type Navigate } from '../nav'
import TransferMenu, { AI_ICON } from '../components/storage/TransferMenu'
import { useVoicesSetup } from '../useAiSetup'
import { useStorages } from '../storageChoice'

/** An audio file of Media, read as it is heard (docs/SPEC-media-listen.md §5).
 *  A private one is opened by who shows it: its path never reaches the address. */
export default function ListenView({ params, first, navigate, onQueued }: {
  params: URLSearchParams
  /** Nothing came before it, to go back to. */
  first: boolean
  navigate: Navigate
  /** Files were sent to be prepared. */
  onQueued: () => void
}) {
  const file = useListening()
  const storage = params.get('s'), path = params.get('p')
  const open = useEffectEvent(() => {
    if (storage && path) void listenTo(storage, path)
    else if (!listening()) navigate('media')
  })
  useEffect(() => { open() }, [storage, path])
  // The next file of the folder: the address follows.
  useEffect(() => {
    if (file) replaceParams('listen', file.private ? {} : { s: file.storage, p: file.path })
  }, [file?.storage, file?.path, file?.private]) // eslint-disable-line react-hooks/exhaustive-deps

  const back = () => { if (first) navigate('media'); else window.history.back() }
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || covered()) return
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, select')) return
    const act = { ' ': toggle, ArrowUp: () => step(-1), ArrowDown: () => step(1), r: again, R: again, Escape: back }[e.key]
    // A button reached with the keyboard keeps its own Space.
    if (!act || (e.key === ' ' && target.matches('button:focus-visible'))) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!e.repeat || e.key.startsWith('Arrow')) act()
  })
  useEffect(() => {
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-base-100 md:left-27">
      {file && <Page key={`${file.storage}|${file.path}`} file={file} onBack={back} onQueued={onQueued} />}
    </div>
  )
}

function Page({ file, onBack, onQueued }: { file: Listening; onBack: () => void; onQueued: () => void }) {
  const { lines, read, duration, state, choice, language, dubbed, aside } = file
  const at = usePlace()
  const storages = useStorages()
  const [held, setHeld] = useState(false)
  const [setup] = useVoicesSetup()
  const parts = setup?.parts ?? []
  const [preparing, setPreparing] = useState<{ paths?: string[] } | null>(null)
  const whole = parts.length > 0 && file.files.length > 1 ? () => setPreparing({}) : undefined
  const rows = useMemo(() => rowsOf(lines, read, duration, line => tonguesOf({ choice, language, dubbed }, line)), [lines, read, duration, choice, language, dubbed])
  const colours = useMemo(() => coloursOf(lines), [lines])
  const bands = useMemo(() => bandsOf(lines, duration), [lines, duration])
  const { hear } = tongues(choice, language)
  const shown = shownOf({ state, lines, read, duration })
  const flat = shown === 'silent' || shown === 'off'
  useEffect(() => { if (flat) void askShape() }, [flat])
  const line = lines[lineAt(lines, at)]
  const go = (t: number) => { setHeld(false); seek(t) }
  // The next file is private: the TV waits for its passphrase.
  const locked = useLockedNext()
  const say = shown === 'off' ? null : sayOf(file, at)
  // What stopped its voices is said on the dock, where it says how they are.
  const wrong = file.error ?? (say ? null : state?.setup?.error ? 'AI voices could not be installed. The original plays.' : state?.error ? 'AI voices stopped. The original plays.' : null)
  return (
    <div data-says={say ? '' : undefined} className="absolute inset-0 listen-page" style={{ '--cur': shown === 'lines' && line ? colourOf(colours.get(line.who) ?? 0) : colourOf(6) } as CSSProperties}>
      <div aria-hidden="true" className="listen-glow pointer-events-none absolute inset-0" />
      {shown === 'lines' && (
        <ReadAlong
          rows={rows} colours={colours} both={choice.both} aside={aside} says={say !== null}
          held={held} onHeld={() => setHeld(true)} onGo={go}
          onOther={r => { setHeld(false); if (r.kind === 'line') void sayOnce(lines.indexOf(r.line)) }}
        />
      )}
      {shown === 'first' && <First file={file} dub={hear === 'src' ? null : LANGUAGE[hear]} onPrepare={whole} />}
      {flat && <Silent file={file} shown={shown} at={at} />}

      <header className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 px-2 pt-[calc(0.625rem+env(safe-area-inset-top))] md:px-4.5 md:pt-4">
        <IconButton name="back" label="Back to the folder" onClick={onBack} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold tracking-tight">{file.title}</h1>
          <p className="truncate text-[12.5px] text-base-content/75">
            {file.screen ? <span className="text-primary">On {file.screen.device}</span> : segments(file.folder).pop() ?? storages.find(s => s.id === file.storage)?.label ?? ''}
          </p>
        </div>
        <SendMenu file={file} />
        {parts.length > 0 && (
          <TransferMenu
            name={file.title} className="[&>summary]:size-11"
            extra={[
              { label: 'Prepare this file…', icon: AI_ICON, onClick: () => setPreparing({ paths: [file.path] }) },
              ...(whole ? [{ label: 'Prepare the folder…', icon: AI_ICON, onClick: whole }] : []),
            ]}
          />
        )}
      </header>

      {locked ? (
        <Float>
          <p role="status" className="flex min-h-11 min-w-0 items-center gap-1 rounded-2xl bg-base-300 pl-4 pr-1.5 text-[13.5px] shadow-lg">
            <span className="min-w-0 truncate">The TV stopped: {locked.title} is private</span>
            <button type="button" onClick={() => void playNext()} className="min-h-11 shrink-0 px-2.5 font-semibold text-primary">Play next</button>
          </p>
        </Float>
      ) : wrong ? (
        <Float>
          <p role="status" className="flex min-h-11 items-center gap-1 rounded-2xl bg-base-300 pl-4 pr-1.5 text-[13.5px] shadow-lg">
            {wrong}
            <button type="button" onClick={retryVoices} className="min-h-11 shrink-0 px-2.5 font-semibold text-primary">Try again</button>
          </p>
        </Float>
      ) : held && shown === 'lines' && (
        <Float>
          <button type="button" onClick={() => setHeld(false)} className="h-11 rounded-full bg-base-content px-4.5 text-sm font-semibold whitespace-nowrap text-primary-content shadow-lg">Back to the voice</button>
        </Float>
      )}
      <Dock file={file} bands={bands} shown={shown} say={say} />
      {preparing && (
        <PrepareSheet
          of={{ storage: file.storage, folder: file.folder, paths: preparing.paths, private: file.private, choice }} parts={parts}
          onQueued={onQueued} onClose={() => setPreparing(null)}
        />
      )}
    </div>
  )
}

/** Just over the dock. */
const Float = ({ children }: { children: ReactNode }) => (
  <div className="pointer-events-none absolute inset-x-3 bottom-[calc(12.5rem+var(--says,0px)+env(safe-area-inset-bottom))] z-10 flex justify-center *:pointer-events-auto md:bottom-[calc(7rem+var(--says,0px))]">{children}</div>
)

function First({ file, dub, onPrepare }: { file: Listening; dub: string | null; onPrepare?: () => void }) {
  const { setup, starts } = file.state!
  return (
    <div className="absolute inset-x-7 top-[30dvh] mx-auto max-w-[34rem]">
      <p className="text-[25px]/[1.3] tracking-[-.012em] text-balance">
        You can listen now.{' '}
        {setup ? `AI voices are being installed${setup.progress != null ? `, ${Math.round(setup.progress * 100)}%` : ''}.`
          : starts != null && starts > 1 ? `The words arrive in about ${Math.ceil(starts)} s.` : 'The words arrive soon.'}
      </p>
      <p className="mt-3 text-[15px]/[1.5] text-base-content/75">
        {dub ? `You hear the original until the ${dub} voices are ready.` : 'You hear the original, and read it as soon as it is written down.'}
        {!file.private && ' Both are kept for next time.'}
      </p>
      {onPrepare && <button type="button" onClick={onPrepare} className="mt-5 h-11 rounded-xl bg-white/8 px-4 text-sm font-medium hover:bg-white/14">Prepare the whole folder</button>}
    </div>
  )
}

/** Music, or a file nobody can read: its shape fills the page, and is a seek bar too. */
function Silent({ file, shown, at }: { file: Listening; shown: Shown; at: number }) {
  const shape = useMemo(() => levels(file.shape ?? ''), [file.shape])
  const whole = file.state?.done
  return (
    <div className="absolute inset-x-5 top-[22dvh] bottom-[15rem] flex flex-col justify-center gap-6 md:inset-x-16 md:bottom-40">
      <Ribbon bands={[]} read={[]} shape={shape} duration={file.duration} at={at} onSeek={seek} label="Place in the sound" className="h-[min(38dvh,20rem)]" />
      {shown === 'silent' && (
        <p className="text-center text-[15px] text-base-content/75">
          {whole ? 'Nobody speaks in this file.' : 'Nobody has spoken so far. The rest is read as you listen.'}
        </p>
      )}
    </div>
  )
}
