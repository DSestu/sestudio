import { useState } from 'react'
import { downloadedThumbUrl, type DownloadedFile } from '../../api'
import { fmtSize } from '../../downloadedLibrary'
import {
  UNKNOWN, copyToPlay, count, isWatched, lastLang, lengthOf, nextOf, progressOf, seasonsOf, timeLeft, versionLabels,
  type Copy, type MediaEpisode, type MediaItem,
} from '../../mediaItems'
import { parentOf, relOf, titleEntries, type OnTransfer } from '../../transfers'
import type { WatchEntry } from '../../watchState'
import { Poster } from '../MediaCard'
import RatingBadge from '../RatingBadge'
import ResponsiveModal from '../ResponsiveModal'
import TransferMenu, { COPY_ICON, DELETE_ICON, MOVE_ICON, TransferIcon } from '../storage/TransferMenu'

/** The files with no episode number: extras, specials, or a film cut out of the numbering. */
const OTHER = -1

/** An episode's own name, or its number when its file gives none. */
function nameOf(item: MediaItem, ep: MediaEpisode): string {
  const { file, title } = ep.copies[0]
  if (file.recorded) {
    const day = new Date(file.recorded).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    return file.title && file.title !== title.series && file.title !== title.name ? `${file.title} · ${day}` : day
  }
  if (item.kind === 'film') return file.disc ? `Part ${file.disc}` : item.name
  // "Episode 3", and a file named by its number alone, both read as that.
  const said = file.title.replace(/^(?:e|ep|episode|épisode)?[\s._-]*0*(\d+)$/i, '$1')
  return !said || said === String(ep.number) ? `Episode ${ep.number}` : file.title
}

/**
 * Everything one title is made of (docs/SPEC-media.md §6): its seasons, one row per
 * episode, one chip per version, and what can be done with the files.
 */
export default function TitleSheet({ item, watched, away, storageLabel, canSend, onPlay, onTransfer, canDelete, onDelete, onFix, onShowInFiles, onClose }: {
  item: MediaItem
  watched: Record<string, WatchEntry>
  /** The storages that do not answer. */
  away: Set<string>
  /** Names a storage; undefined when there is only one. */
  storageLabel?: (id: string) => string
  canSend: (copy: Copy) => boolean
  onPlay: (copy: Copy) => void
  onTransfer: OnTransfer
  canDelete: (copy: Copy) => boolean
  /** Asks before anything is deleted. */
  onDelete: (files: DownloadedFile[]) => void
  onFix: () => void
  onShowInFiles: () => void
  onClose: () => void
}) {
  const next = nextOf(item, watched)
  const lang = lastLang(item, watched)
  const seasons: number[] = seasonsOf(item)
  if (item.kind === 'show' && item.episodes.some(e => !e.number)) seasons.push(OTHER)
  const [picked, setPicked] = useState(next.episode.number ? next.episode.season : seasons[0])
  const season = seasons.includes(picked) ? picked : seasons[0]
  const rows = item.kind !== 'show' ? item.episodes
    : item.episodes.filter(e => (season === OTHER ? !e.number : e.number && e.season === season))
  const files = rows.flatMap(e => e.copies.map(c => c.file))
  const movable = rows.flatMap(e => e.copies.filter(canSend).map(c => c.file))
  const erasable = rows.flatMap(e => e.copies.filter(canDelete).map(c => c.file))
  const label = storageLabel ?? (id => id)

  const code = (e: MediaEpisode) => (seasons.length > 1 ? `S${e.season} E${e.number}` : `E${e.number}`)
  const playLabel = item.kind === 'show' && next.episode.number
    ? `${next.entry ? 'Resume' : 'Play'} ${code(next.episode)}`
    : next.entry ? 'Resume' : 'Play'
  const wholeName = seasons.length > 1 && season !== undefined
    ? `${item.name}, ${season === OTHER ? 'other files' : `season ${season}`}` : item.name
  const sendAll = (mode: 'copy' | 'move') => onTransfer({ mode, name: wholeName, entries: titleEntries(movable) })
  const facts = [
    item.year || '',
    seasons.length > 1 && count(seasons.filter(s => s !== OTHER).length, 'season'),
    count(item.files.length, 'file'),
    fmtSize(item.size),
    storageLabel && item.storages.map(label).join(' + '),
    isWatched(item, watched) && 'Watched',
  ].filter(Boolean).join(' · ')

  return (
    <ResponsiveModal onClose={onClose} boxClassName="max-w-4xl p-0 flex flex-col max-h-[min(88dvh,56rem)]">
      <div className="overflow-y-auto px-4 sm:px-7 pt-5 sm:pt-7">
        <div className="flex items-start gap-4">
          <span className={`${item.poster ? 'w-16 sm:w-24' : 'w-32 sm:w-44'} shrink-0 overflow-hidden rounded-box bg-base-300`}>
            <Poster url={item.poster || downloadedThumbUrl(next.episode.copies[0].file.path)} className={`w-full ${item.poster ? 'aspect-[2/3]' : 'aspect-video'}`} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-xl sm:text-2xl font-semibold tracking-tight break-words">{item.name}</h3>
            <p className="mt-1 text-sm text-base-content/70">{facts}</p>
            {(item.genres.length > 0 || item.rating > 0) && (
              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-base-content/70">
                <RatingBadge rating={item.rating} />
                {item.genres.slice(0, 3).join(', ')}
              </p>
            )}
            <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-3 text-sm text-primary">
              <button type="button" onClick={onShowInFiles} className="hit relative hover:underline underline-offset-4">Show in Files</button>
              <button type="button" onClick={onFix} className="hit relative hover:underline underline-offset-4">Wrong title? Fix it</button>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="hit relative btn btn-ghost btn-square btn-sm shrink-0 -mr-1.5 -mt-1">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <button type="button" onClick={() => onPlay(copyToPlay(next.episode, watched, lang, away))} className="btn btn-primary max-sm:h-11 gap-2">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            {playLabel}
          </button>
          {seasons.length > 1 && (
            <div role="group" aria-label="Season" className="flex min-w-0 overflow-x-auto no-scrollbar rounded-full border border-base-content/15 p-1">
              {seasons.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={s === season}
                  aria-label={s === OTHER ? 'Other files' : `Season ${s}`}
                  ref={el => { if (s === season) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }}
                  onClick={() => setPicked(s)}
                  className={`shrink-0 rounded-full px-3.5 h-9 max-sm:h-10 max-sm:min-w-11 max-sm:flex-1 text-sm whitespace-nowrap transition-colors ${s === season ? 'bg-primary/24 font-semibold' : 'text-base-content/70 hover:text-base-content'}`}
                >
                  {s === OTHER ? `Other · ${item.episodes.filter(e => !e.number).length}` : i === 0 ? `Season ${s}` : s}
                </button>
              ))}
            </div>
          )}
        </div>

        <ul className="mt-4 border-t border-base-content/10">
          {rows.map((ep, i) => {
            const entry = progressOf(ep, watched)
            const main = copyToPlay(ep, watched, lang, away)
            const labels = versionLabels(ep, label)
            const name = nameOf(item, ep)
            const part = ep.copies[0].file.part
            const isNext = ep === next.episode && next.started && !next.entry
            const state = entry?.watched
              ? <span className="text-success shrink-0" title="Watched"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Watched"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
              : entry ? <span className="badge badge-sm badge-primary badge-soft shrink-0">{timeLeft(entry)}</span>
              : isNext ? <span className="badge badge-sm badge-primary shrink-0">Next</span> : null
            return (
              <li key={ep.key} className="border-b border-base-content/10">
                {/* A show kept in parts says where each begins. */}
                {part && part !== rows[i - 1]?.copies[0].file.part && <p className="pt-4 pb-1 text-sm font-semibold">{part}</p>}
                <div className="flex flex-col gap-x-3 gap-y-2 py-1.5 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => onPlay(main)}
                    aria-label={`Play ${ep.number ? `episode ${ep.number}, ` : ''}${name}`}
                    className="group/row flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-field text-left"
                  >
                    {ep.number > 0 && <span className="w-7 shrink-0 text-base-content/60 tabular-nums">{ep.number}</span>}
                    <span className="min-w-0 truncate group-hover/row:text-primary transition-colors">{name}</span>
                    {state}
                    <span className="ml-auto sm:hidden shrink-0 text-sm text-base-content/60 tabular-nums">{fmtSize(main.file.size)}</span>
                  </button>
                  <div role="group" aria-label="Versions" className={`flex flex-wrap items-center gap-1.5 sm:justify-end max-sm:pb-1.5 ${ep.number ? 'max-sm:pl-10' : ''}`}>
                    {/* A lone version nobody can name says nothing: its row plays it. */}
                    {!(ep.copies.length === 1 && labels[0] === UNKNOWN) && ep.copies.map((copy, c) => {
                      const off = away.has(copy.file.storage ?? 'local')
                      return (
                        <button
                          key={copy.file.path}
                          type="button"
                          disabled={off}
                          onClick={() => onPlay(copy)}
                          aria-label={`Play ${labels[c]}${off ? ', offline' : ''}`}
                          title={off ? `${label(copy.file.storage ?? 'local')} is offline` : `Play ${labels[c]}`}
                          className={`rounded-full border px-3 h-8 max-sm:h-11 text-sm transition-colors disabled:opacity-40 ${copy === main ? 'border-primary bg-primary/12' : 'border-base-content/20 hover:border-primary/70'}`}
                        >
                          {labels[c]}
                        </button>
                      )
                    })}
                  </div>
                  <span className="hidden sm:block w-28 shrink-0 text-right text-sm text-base-content/60 tabular-nums">
                    {[main.file.duration && lengthOf(main.file.duration), fmtSize(main.file.size)].filter(Boolean).join(' · ')}
                  </span>
                  {ep.copies.some(c => canSend(c) || canDelete(c)) && (
                    <TransferMenu
                      name={name}
                      className="max-sm:hidden"
                      onDelete={ep.copies.some(canDelete) ? () => onDelete(ep.copies.filter(canDelete).map(c => c.file)) : undefined}
                      onPick={!ep.copies.some(canSend) ? undefined : mode => onTransfer({
                        mode, name,
                        entries: ep.copies.filter(canSend).map(({ file }) => ({ file, base: parentOf(relOf(file)) })),
                      })}
                    />
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        <div className="h-4" />
      </div>

      {(movable.length > 0 || erasable.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-base-content/10 px-4 sm:px-7 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <span className="text-sm text-base-content/70 max-sm:basis-full">
            {seasons.length > 1 ? `${season === OTHER ? 'Other' : `Season ${season}`} · ` : ''}{count(files.length, 'file')}
          </span>
          <div className="flex gap-2 max-sm:basis-full sm:ml-auto">
            {movable.length > 0 && (
              <>
                <button type="button" onClick={() => sendAll('copy')} className="btn btn-sm max-sm:h-11 max-sm:flex-1 gap-1.5"><TransferIcon d={COPY_ICON} /> Copy</button>
                <button type="button" onClick={() => sendAll('move')} className="btn btn-sm max-sm:h-11 max-sm:flex-1 gap-1.5"><TransferIcon d={MOVE_ICON} /> Move</button>
              </>
            )}
            {erasable.length > 0 && <button type="button" onClick={() => onDelete(erasable)} className="btn btn-sm max-sm:h-11 max-sm:flex-1 gap-1.5 text-error"><TransferIcon d={DELETE_ICON} /> Delete…</button>}
          </div>
        </div>
      )}
    </ResponsiveModal>
  )
}
