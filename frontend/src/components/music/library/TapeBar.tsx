import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import ResponsiveModal from '../../ResponsiveModal'
import { useModalBack } from '../../../useModalBack'
import type { MusicTrack } from '../../../musicLibrary'
import { librariesApi, type AnalysisStatus } from '../../../musicLibraries'
import { useSummaryProgress } from '../../../musicMeta'
import { setColour, type Colour } from '../../../musicGrouping'
import { totalTime } from '../format'
import { MOOD_ORDER, type Facts } from './facts'
import { groupingLabel, sortLabel, type Grouping } from './grouping'
import { SHAPES, type Shape } from './tapeLayout'
import { Ic } from './icons'
import { Term } from '../Term'
import type { TermKey } from '../terms'
import { energyColor, genreColor, UNREAD } from './sigil'

// The bar above the tape (SPEC-music-library §2.4): source chip, counts, Grouped / Best blend
// (+ shape), the grouping read-back, colour, Add all; a legend for the colour under it.

export type Order = 'grouped' | 'blend'
const BEST: Partial<Record<Order, TermKey>> = { blend: 'bestBlend' }
export type { Shape }

export function Seg<T extends string | number | boolean>({ options, value, onPick, label, big, disabled, terms }: { options: readonly (readonly [T, string])[]; value: T; onPick: (v: T) => void; label: string; big?: boolean; disabled?: boolean; /** Options that explain themselves on hover, focus or long-press. */ terms?: Partial<Record<Extract<T, string>, TermKey>> }) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-0.5 rounded-xl bg-black/25 p-0.5">
      {options.map(([k, l]) => {
        const b = <button key={String(k)} disabled={disabled} onClick={() => onPick(k)} aria-pressed={value === k} className={`disabled:opacity-40 ${big ? 'h-11' : 'h-8 pointer-coarse:h-11'} rounded-[9px] px-3 text-xs ${value === k ? 'bg-primary/20 text-base-content' : 'text-base-content/65 hover:text-base-content'}`}>{l}</button>
        const t = terms?.[k as Extract<T, string>]
        return t ? <Term key={String(k)} k={t}>{b}</Term> : b
      })}
    </div>
  )
}

export default function TapeBar({ source, onClearSource, tracks, grouping, order, onOrder, shape, onShape, colour, facts, blendLine, onAddAll, onPlayAll, addLabel, wide, children }: {
  source?: { kind: string; name: string }
  onClearSource: () => void
  tracks: MusicTrack[]
  grouping: Grouping
  order: Order
  onOrder: (o: Order) => void
  shape: Shape
  onShape: (s: Shape) => void
  colour: Colour
  facts: Facts
  /** Best blend's summary, once the server answered. */
  blendLine?: string
  onAddAll: () => void
  /** Plays the tape's tracks in its order, from the first. */
  onPlayAll: () => void
  /** Where Add all sends the tracks: "Queue" or the open playlist's name. */
  addLabel: string
  wide: boolean
  /** The Blend by chip (PR 9) and the selection chip (PR 7). */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  useModalBack(open, () => setOpen(false))
  const orders = [['grouped', 'Grouped'], ['blend', 'Best blend']] as const
  const colours = [['mood', 'Mood'], ['energy', 'Energy'], ['genre', 'Genre']] as const
  const chip = (h: string) => (
    <span className={`flex ${h} shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium ${source ? 'bg-primary/15 text-primary' : 'bg-white/6 text-base-content/80'}`}>
      {source ? <>{source.kind}: {source.name}<button onClick={onClearSource} aria-label="Back to the whole library" className="ml-1 grid size-5 place-items-center rounded-md hover:bg-white/10"><Ic name="close" size={12} width={2.4} /></button></> : 'Whole library'}
    </span>
  )
  const addAll = (cls: string, close?: boolean) => (
    <button onClick={() => { if (close) setOpen(false); onAddAll() }} className={`btn gap-1 rounded-xl ${cls}`}><Ic name="plus" size={14} width={2.2} />Add all to {addLabel}</button>
  )
  const playAll = (cls: string, close?: boolean) => (
    <button disabled={!tracks.length} onClick={() => { if (close) setOpen(false); onPlayAll() }} className={`btn gap-1 rounded-xl ${cls}`}><Ic name="play" size={12} />Play all</button>
  )
  const secs = tracks.reduce((s, t) => s + t.duration, 0)
  const label = 'mr-1.5 text-xs text-base-content/65'
  return (
    <div className="flex flex-col gap-1 px-1">
      {wide ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {chip('h-8')}
            <span className="text-[13px] text-base-content/65"><b className="font-semibold text-base-content">{tracks.length}</b> tracks · {totalTime(secs)}</span>
            <span className="flex-1" />
            {playAll('btn-sm')}
            {addAll('btn-sm')}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center"><span className={label}>Order</span><Seg label="Order" options={orders} value={order} onPick={onOrder} terms={BEST} /></span>
            {order === 'blend' && <Term k="shape"><Seg label="Shape" options={SHAPES.map(s => [s, s] as const)} value={shape} onPick={onShape} /></Term>}
            <span className="inline-flex items-center"><span className={label}>Colour</span><Seg label="Colour tracks by" options={colours} value={colour} onPick={setColour} /></span>
            {order === 'blend' && blendLine && <span className="text-xs text-base-content/65">{blendLine}</span>}
            {order === 'grouped' && <span className="hidden text-xs text-base-content/65 lg:inline" title="Change grouping and sorting in the explorer">{groupingLabel(grouping)} · {sortLabel(grouping)}</span>}
            {children}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            {chip('h-11')}
            <span className="min-w-0 truncate text-[13px] text-base-content/65">{tracks.length} · {totalTime(secs)}</span>
            <span className="flex-1" />
            <button onClick={() => setOpen(true)} className="flex h-11 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-xl bg-white/6 pl-3 pr-2 text-[13px]">{colours.find(c => c[0] === colour)![1]} · {orders.find(o => o[0] === order)![1]} <Ic name="down" size={12} width={2} className="text-base-content/65" /></button>
          </div>
          {children}
          {open && createPortal(
            <ResponsiveModal onClose={() => setOpen(false)} boxClassName="flex flex-col gap-3">
              <h2 className="text-base font-semibold">View</h2>
              <h3 className="text-xs font-medium text-base-content/65">Order</h3>
              <Seg big label="Order" options={orders} value={order} onPick={onOrder} terms={BEST} />
              {order === 'blend' && <Term k="shape"><Seg big label="Shape" options={SHAPES.map(s => [s, s] as const)} value={shape} onPick={onShape} /></Term>}
              <h3 className="text-xs font-medium text-base-content/65">Colour</h3>
              <Seg big label="Colour tracks by" options={colours} value={colour} onPick={setColour} />
              {playAll('h-11 w-full', true)}
              {addAll('h-11 w-full', true)}
              <button onClick={() => setOpen(false)} className="btn btn-ghost min-h-11">Close</button>
            </ResponsiveModal>,
            document.body,
          )}
        </>
      )}
      <Legend tracks={tracks} colour={colour} facts={facts} />
    </div>
  )
}

/** Mood counts, the energy gradient, or the top 8 genres, following the colour choice. */
function Legend({ tracks, colour, facts }: { tracks: MusicTrack[]; colour: Colour; facts: Facts }) {
  const ids = useMemo(() => tracks.filter(t => t.library !== 'online').map(t => t.id), [tracks])
  const { answered, total } = useSummaryProgress(ids)
  const [status, setStatus] = useState<AnalysisStatus>()
  useEffect(() => {
    let alive = true
    const poll = () => librariesApi.analysisStatus().then(s => { if (alive) setStatus(s) }, () => {})
    void poll()
    const id = window.setInterval(poll, 3000)
    return () => { alive = false; window.clearInterval(id) }
  }, [])
  // Reading the summaries comes first; the server's run only counts while it has tracks left.
  const reading = answered < total
  const analysing = !!status?.running && status.done < status.total
  if (reading || analysing) {
    const [done, of, text] = reading ? [answered, total, "Reading the library's analysis…"] : [status!.done, status!.total, `Analysing ${status!.done} of ${status!.total}`]
    return (
      <div className="flex items-center gap-3 text-xs text-base-content/65" role="status">
        <span className="min-w-0 truncate">{text}</span>
        <span className="h-1 min-w-12 max-w-40 flex-1 overflow-hidden rounded-full bg-white/8"><i className="block h-full rounded-full bg-primary" style={{ width: `${(done / of) * 100}%` }} /></span>
        <span className="shrink-0 whitespace-nowrap tabular-nums">{done} / {of}</span>
      </div>
    )
  }
  if (colour === 'energy') {
    return (
      <div className="flex items-center gap-2 text-xs text-base-content/65">
        <span>Energy</span>
        <span className="h-2 w-40 rounded-full" style={{ background: `linear-gradient(90deg, ${energyColor(0)}, ${energyColor(40)}, ${energyColor(70)}, ${energyColor(100)})` }} />
        <span>Calm → Intense</span>
      </div>
    )
  }
  const counts = new Map<string, number>()
  for (const t of tracks) {
    const f = facts(t.id)
    const k = colour === 'genre' ? f.genre : f.mood?.word
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const items = colour === 'genre'
    ? [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([g, n]) => ({ k: g, n, c: genreColor(g) }))
    : MOOD_ORDER.filter(w => counts.has(w)).map(w => ({ k: w, n: counts.get(w)!, c: tracks.map(t => facts(t.id).mood).find(m => m?.word === w)?.color ?? UNREAD }))
  const unread = tracks.length - [...counts.values()].reduce((a, b) => a + b, 0)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/65">
      {items.map(i => <span key={i.k} className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: i.c }} />{i.k} <b className="font-medium text-base-content/80">{i.n}</b></span>)}
      {unread > 0 && <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: UNREAD }} /><Term k="unread"><span>Unread</span></Term> <b className="font-medium text-base-content/80">{unread}</b></span>}
    </div>
  )
}
