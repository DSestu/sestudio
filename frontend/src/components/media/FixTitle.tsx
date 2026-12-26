import { useEffect, useState, type ReactNode } from 'react'
import { sayTitle, searchTitles, type DownloadedFile, type TitleAnswer, type TitleMeta } from '../../api'
import { refreshDownloadedLibrary, useDownloadedLibrary } from '../../downloadedLibrary'
import { count, itemsOf } from '../../mediaItems'
import { useStorages } from '../../storageChoice'
import { matchKey } from '../../topMatch'
import { relOf } from '../../transfers'
import { useModalBack } from '../../useModalBack'
import { Poster } from '../MediaCard'
import ResponsiveModal from '../ResponsiveModal'
import { TransferIcon } from '../storage/TransferMenu'

const FOLDER = 'M4 7v10a2 2 0 002 2h12a2 2 0 002-2V9a2 2 0 00-2-2h-6L10 5H6a2 2 0 00-2 2z'
const VIDEO = 'M4 5h16v14H4zM8 5v14M16 5v14M4 12h16'
const NAMES = 'M4 12a8 8 0 1 0 2.5-5.800M4 4v4h4'
const RESULTS = 6

type Pick = 'own' | 'separate' | 'auto' | TitleMeta

/**
 * Says once what some files are (docs/SPEC-media.md §4, M4). What is chosen wins
 * over their names, for their folder too. A private title is named here, and
 * nobody is asked about it.
 */
export default function FixTitle({ files, folder, onClose }: {
  files: DownloadedFile[]
  /** The folder they were taken from as a whole, by its name. */
  folder?: string
  onClose: () => void
}) {
  useModalBack(true, onClose)
  const library = useDownloadedLibrary()
  const storages = useStorages()
  // As it was when it was asked: the listing changes under it once it is answered.
  const [it] = useState(() => {
    const paths = new Set(files.map(f => f.path))
    const items = itemsOf(library).filter(i => i.files.some(f => paths.has(f.path)))
    const titles = items.flatMap(i => i.episodes.flatMap(e => e.copies)).filter(c => paths.has(c.file.path)).map(c => c.title)
    return {
      show: items.length === 1 ? items[0].kind === 'show' : files.length > 1,
      name: folder ?? (titles[0]?.name || titles[0]?.series || ''),
      fixed: titles.some(t => t.fixed),
    }
  })
  const secret = files.every(f => storages.find(s => s.id === (f.storage ?? 'local'))?.private)

  const [text, setText] = useState(it.name)
  const [found, setFound] = useState<{ q: string; titles?: TitleMeta[]; error?: string }>()
  const [picked, setPicked] = useState<Pick | undefined>(secret ? 'own' : undefined)
  const [keepName, setKeepName] = useState(it.show)
  const [state, setState] = useState<'' | 'busy' | string>('')
  const q = text.trim()

  useEffect(() => {
    if (secret || !q) return
    let live = true
    const timer = setTimeout(() => {
      searchTitles(q).then(
        titles => { if (live) setFound({ q, titles: titles.slice(0, RESULTS) }) },
        (e: Error) => { if (live) setFound({ q, error: e.message }) },
      )
    }, 300)
    return () => { live = false; clearTimeout(timer) }
  }, [q, secret])

  const meta = typeof picked === 'object' ? picked : undefined
  // Typed past it: what is chosen has to be on the screen.
  const results = found?.titles ?? []
  const chosen = meta && !results.includes(meta) ? undefined : picked
  const otherName = meta && it.name && matchKey(meta.title) !== matchKey(it.name)
  const ownName = secret ? q : it.name
  const busy = state === 'busy'

  const apply = async () => {
    if (!chosen || busy) return
    const kind = it.show ? 'tv' as const : 'movie' as const
    const answer: TitleAnswer = typeof chosen === 'object'
      ? { said: 'tmdb', kind: chosen.kind, id: chosen.id, name: otherName && keepName ? it.name : '' }
      : chosen === 'own' ? { said: 'own', kind, name: ownName } : { said: chosen, kind }
    setState('busy')
    try {
      await sayTitle(files.map(f => ({ storage: f.storage ?? 'local', path: relOf(f) })), answer)
      await refreshDownloadedLibrary()
      onClose()
    } catch (e) {
      setState((e as Error).message)
    }
  }

  const option = (pick: Pick, picture: ReactNode, title: string, says: string) => (
    <label
      key={typeof pick === 'object' ? `${pick.kind}${pick.id}` : pick}
      className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-box border px-3 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${chosen === pick ? 'border-primary bg-primary/12' : 'border-base-content/15 hover:bg-base-200'}`}
    >
      <input type="radio" name="fix-title" className="radio radio-primary radio-sm shrink-0 outline-none!" checked={chosen === pick} onChange={() => setPicked(pick)} />
      <span className="flex h-12 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-base-300 text-base-content/70">{picture}</span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium">{title}</span>
        <span className="block break-words text-xs text-base-content/60">{says}</span>
      </span>
    </label>
  )

  return (
    <ResponsiveModal onClose={onClose} boxClassName="max-w-lg flex flex-col max-h-[min(88dvh,46rem)]">
      <h3 className="text-lg font-semibold">{files.length > 1 ? `What are these ${files.length} files?` : 'What is this video?'}</h3>
      <p className="mt-1 break-words font-mono text-xs text-base-content/60">{relOf(files[0]).split('/').join(' / ')}</p>
      <label className="input mt-4 h-11 w-full shrink-0">
        {!secret && <TransferIcon d="M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4.5 4.5" className="h-4 w-4 text-base-content/60" />}
        <input
          type={secret ? 'text' : 'search'}
          value={text}
          maxLength={200}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (secret) void apply() } }}
          aria-label={secret ? 'Name' : 'Find it on TMDB'}
          placeholder={secret ? 'Name' : 'Find it on TMDB'}
        />
        {!secret && q && found?.q !== q && <span className="loading loading-spinner loading-xs text-base-content/60" role="status" aria-label="Searching" />}
      </label>
      <fieldset className="mt-3 flex min-h-0 flex-col gap-2 overflow-y-auto p-0.5">
        <legend className="sr-only">What it is</legend>
        {!secret && results.map(m => option(m,
          m.poster ? <Poster url={m.poster} className="h-full w-full" /> : <TransferIcon d={VIDEO} />, m.title,
          [m.kind === 'tv' ? 'Series' : 'Film', m.year || '', m.rating > 0 && `★ ${m.rating.toFixed(1)}`].filter(Boolean).join(' · ')))}
        {!secret && q && found?.q === q && !results.length && (
          <p role="status" className="px-1 py-1.5 text-sm text-base-content/60">{found.error ?? 'TMDB has nothing by that name.'}</p>
        )}
        {option('own', <TransferIcon d={it.show ? FOLDER : VIDEO} />, it.show ? 'Keep as its own show' : 'Keep its own name',
          `Named “${ownName}”, with a still as its picture`)}
        {files.length > 1 && option('separate', <TransferIcon d={VIDEO} />, 'Separate videos', 'Each file is a title of its own')}
        {it.fixed && option('auto', <TransferIcon d={NAMES} />, 'Read the names again', 'Drops what was said here before')}
      </fieldset>
      {otherName && chosen === meta && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" className="checkbox checkbox-primary checkbox-sm" checked={keepName} onChange={e => setKeepName(e.target.checked)} />
          <span className="min-w-0 break-words">Keep the {files.length > 1 ? 'folder' : 'file'}’s name: {it.name}</span>
        </label>
      )}
      {state && !busy && <p role="alert" className="mt-3 text-sm text-error">{state}</p>}
      <div className="modal-action mt-4">
        <button type="button" onClick={onClose} className="btn h-11 sm:h-10 max-sm:flex-1">Cancel</button>
        <button
          type="button"
          disabled={!chosen || (chosen === 'own' && !ownName)}
          aria-disabled={busy}
          onClick={() => void apply()}
          className="btn btn-primary h-11 sm:h-10 max-sm:flex-[2]"
        >
          {busy ? <span role="status">Applying</span> : `Apply to ${count(files.length, 'file')}`}
        </button>
      </div>
    </ResponsiveModal>
  )
}
