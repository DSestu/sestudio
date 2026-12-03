import { useState } from 'react'
import { MOOD_LADDER } from '../../../harmony'
import type { MusicTrack } from '../../../musicLibrary'
import type { LibraryStatus } from '../../../musicLibraries'
import { itemsOf, usePlaylists } from '../../../musicPlaylists'
import { addTracks, nextIndex, queueEnd } from '../adding'
import { fmtTime } from '../format'
import { coarseBands, useFullAnalysis, type Section } from './analysisFull'
import type { Facts } from './facts'
import { Ic } from './icons'
import { trackColor, type Colour } from './sigil'

// The track info panel at the top of the right column (SPEC-music-library §2.5): the selected
// track, else the playing one; × returns to playing, ^ folds it to the title.

const PCS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E' }
const sharp = (n: string) => FLAT[n] ?? n
const SHADE: Record<string, number> = { intro: 30, buildup: 50, build: 50, drop: 72, break: 38, breakdown: 38, outro: 28, verse: 45, chorus: 65 }

export default function TrackInfo({ track, selected, facts, colour, libraries, onClear, onPlay, action }: {
  track: MusicTrack
  /** The track is the selection (else it is what plays). */
  selected: boolean
  facts: Facts
  colour: Colour
  libraries: LibraryStatus[]
  onClear: () => void
  onPlay: () => void
  /** The set action: label and handler (Add to / Remove from playlist). */
  action: { label: string; onClick: () => void; /** Takes the track out: a − instead of a +. */ remove?: boolean }
}) {
  const [folded, setFolded] = useState(false)
  const f = facts(track.id)
  const c = trackColor(f, colour)
  const a = useFullAnalysis(track.id)
  const lists = usePlaylists().filter(n => itemsOf(n).some(i => i.track_id === track.id)).map(n => n.name)
  const path = track.path ?? [libraries.find(l => l.id === track.library)?.path, track.folder, track.title].filter(Boolean).join('\\')
  const h = f.key ? { tonic: sharp(f.key.split(' ')[0]), notes: new Set((f.notes ?? []).map(sharp)) } : undefined
  const bal = [0, 1, 2].map(i => Math.round((f.balance?.[i] ?? 0) * 100))
  const q = f.loading ? <i className="inline-block h-3 w-12 rounded bg-white/8 align-middle" /> : '?'
  const sub = f.mode ? `${h?.tonic ?? ''} ${f.mode}` : ''
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={onPlay} className="btn btn-primary btn-sm rounded-xl gap-1"><svg className="size-3.5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>Play</button>
      <button onClick={() => void addTracks([{ library: track.library, track_id: track.id }], nextIndex(), `${track.title} plays next`)} className="btn btn-sm rounded-xl">Play next</button>
      <button onClick={() => void queueEnd([track])} className="btn btn-sm rounded-xl">Add to queue</button>
      <button onClick={action.onClick} className="btn btn-ghost btn-sm basis-full justify-start gap-1 rounded-xl px-2"><Ic name={action.remove ? 'minus' : 'plus'} size={13} width={2.2} />{action.label}</button>
    </div>
  )
  return (
    <section className="flex flex-col gap-2.5 p-3 text-sm">
      <div className="flex items-center gap-1 text-xs uppercase tracking-wider text-base-content/65">
        <span>{selected ? 'Selected' : 'Playing'}</span>
        <span className="flex-1" />
        {selected && <button onClick={onClear} aria-label="Back to what's playing" className="grid size-6 place-items-center rounded-md hover:bg-white/10"><Ic name="close" size={13} /></button>}
        <button onClick={() => setFolded(v => !v)} aria-label={folded ? 'Show details' : 'Show less'} aria-expanded={!folded} className="grid size-6 place-items-center rounded-md hover:bg-white/10"><Ic name="up" size={13} className={`transition-transform ${folded ? 'rotate-180' : ''}`} /></button>
      </div>
      <div>
        <h3 className="text-base font-semibold leading-tight">{track.title}</h3>
        <p className="text-xs text-base-content/65">{[track.artist, track.album || track.albumName].filter(Boolean).join(' · ')}</p>
      </div>
      {!folded && <>
        <p className="flex min-w-0 items-center gap-1 text-xs text-base-content/65" title={path}><Ic name="folder" size={11} /><span className="truncate">{path}</span></p>
        <Block label="Energy and sections"><Sections curve={f.curve} sections={a?.structure} colour={c} /></Block>
        <div className="grid grid-cols-3 gap-x-3 gap-y-2">
          <Fact k="Tempo" v={f.bpm ? `${Math.round(f.bpm)} BPM` : q} />
          <Fact k="Key" v={f.key ?? q} sub={f.camelot} />
          <Fact k="Mood" v={<><i className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: f.mood?.color ?? c }} />{f.mood?.word ?? q}</>} sub={sub} />
          <Fact k="Energy" v={<>{f.level ?? q} <span className="tabular-nums text-base-content/65">{f.energy ?? ''}</span></>} sub={f.energyIn != null && f.energyOut != null ? `in ${f.energyIn} → out ${f.energyOut}` : ''} />
          <Fact k="Genre" v={f.genre ?? q} />
          <Fact k="Length" v={fmtTime(track.duration)} />
        </div>
        {actions}
        <div className="-mx-3 flex flex-col">
          <Fold id="spectrum" label="Spectrum" gist="low → high">{a?.bands ? <Spectrum bands={a.bands} colour={c} /> : <p className="text-xs text-base-content/65">Reading…</p>}</Fold>
          <Fold id="balance" label="Balance" gist={`Bass ${bal[0]} · Mids ${bal[1]} · Highs ${bal[2]}`}>
            <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1 text-xs">
              {(['Bass', 'Mids', 'Highs'] as const).map((k, i) => <FragmentRow key={k} k={k} v={bal[i]} colour={c} />)}
            </div>
          </Fold>
          {h && (
            <Fold id="harmony" label="Harmony" gist={f.key}>
              <div className="grid grid-cols-12 gap-0.5">
                {PCS.map(n => (
                  <span key={n} className={`grid h-6 place-items-center rounded text-xs ${n === h.tonic ? 'font-semibold text-base-100' : h.notes.has(n) ? 'text-base-content' : 'text-base-content/65'}`} style={{ background: n === h.tonic ? c : h.notes.has(n) ? `color-mix(in oklch, ${c} 30%, transparent)` : 'rgb(255 255 255 / .04)' }}>{n}</span>
                ))}
              </div>
              <div className="mt-1 flex gap-0.5">
                {MOOD_LADDER.map(m => (
                  <span key={m.mode} title={m.mode} className={`flex-1 truncate rounded px-0.5 text-center text-xs leading-5 ${m.mode === f.mode ? 'font-semibold text-base-100' : 'text-base-content/65'}`} style={{ background: m.mode === f.mode ? m.color : 'rgb(255 255 255 / .04)' }}>{m.word}</span>
                ))}
              </div>
            </Fold>
          )}
        </div>
        {lists.length > 0 && <p className="text-xs text-base-content/65">In {lists.join(', ')}</p>}
      </>}
    </section>
  )
}

const FOLD_KEY = 'sestudio.trackinfo.folded'
const readOpen = (): string[] => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]') } catch { return [] } }

/** A fold row: name left, gist right; closed by default, and remembers being opened. */
function Fold({ id, label, gist, children }: { id: string; label: string; gist?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => readOpen().includes(id))
  const toggle = () => {
    const now = !open
    setOpen(now)
    try { localStorage.setItem(FOLD_KEY, JSON.stringify([...readOpen().filter(k => k !== id), ...(now ? [id] : [])])) } catch { /* private mode: not kept */ }
  }
  return (
    <div className="border-t border-white/6">
      <button onClick={toggle} aria-expanded={open} className="flex h-10 w-full items-center gap-2 px-3 text-left text-sm hover:bg-white/5">
        <span>{label}</span>
        <span className="flex-1" />
        {gist && <span className="truncate text-xs text-base-content/65">{gist}</span>}
        <Ic name={open ? 'down' : 'right'} size={12} width={2} className="text-base-content/65" />
      </button>
      {open && <div className="px-3 pb-3">{children}</div>}
    </div>
  )
}

function Block({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-base-content/65">{label}{hint && <small className="ml-1.5 text-base-content/65">{hint}</small>}</span>
      {children}
    </div>
  )
}

function Fact({ k, v, sub }: { k: string; v: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 leading-tight">
      <span className="block text-xs uppercase tracking-wider text-base-content/65">{k}</span>
      <b className="block truncate text-[13px] font-medium">{v}</b>
      {sub && <small className="block truncate text-xs text-base-content/65">{sub}</small>}
    </div>
  )
}

function FragmentRow({ k, v, colour }: { k: string; v: number; colour: string }) {
  return (
    <>
      <span className="text-base-content/65">{k}</span>
      <i className="block h-1.5 overflow-hidden rounded-full bg-white/8"><u className="block h-full rounded-full" style={{ width: `${v}%`, background: colour }} /></i>
      <b className="tabular-nums font-medium">{v}</b>
    </>
  )
}

/** The energy curve as a filled line, the sections as labelled bars under it. */
export function Sections({ curve, sections = [], colour, w = 296, h = 56 }: { curve?: number[]; sections?: Section[]; colour: string; w?: number; h?: number }) {
  const v = curve?.length ? curve : [20, 20]
  const n = v.length
  const pts = v.map((e, i) => `${((i / (n - 1)) * w).toFixed(1)},${(h - 4 - (e / 100) * (h - 8)).toFixed(1)}`)
  const end = Math.max(1, ...sections.map(s => s.end_bar))
  return (
    <svg viewBox={`0 0 ${w} ${h + 22}`} className="block w-full" style={{ aspectRatio: `${w} / ${h + 22}` }} aria-hidden="true">
      <path d={`M0,${h}L${pts.join('L')}L${w},${h}Z`} fill={colour} fillOpacity=".35" />
      <path d={`M${pts.join('L')}`} fill="none" stroke={colour} strokeWidth="1.6" />
      {sections.map((s, i) => {
        const x = (s.start_bar / end) * w
        const sw = Math.max(2, ((s.end_bar - s.start_bar) / end) * w - 2)
        return (
          <g key={i}>
            <rect x={x} y={h + 4} width={sw} height={14} rx={3} fill={`oklch(${SHADE[s.label] ?? 45}% .04 240)`} />
            {sw > 30 && <text x={x + 4} y={h + 14.5} fontSize="9.5" fill="oklch(92% .01 240)">{s.label}</text>}
          </g>
        )
      })}
    </svg>
  )
}

function Spectrum({ bands, colour }: { bands: number[][]; colour: string }) {
  const B = coarseBands(bands, 48)
  const rows = B.length, cols = B[0]?.length ?? 0
  const mx = Math.max(1, ...B.flat())
  const W = 296, H = 54, cw = W / cols, ch = H / rows
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{ aspectRatio: `${W} / ${H}` }} aria-hidden="true">
      {B.map((row, r) => row.map((v, c) => (
        <rect key={`${r}-${c}`} x={(c * cw).toFixed(1)} y={((rows - 1 - r) * ch).toFixed(1)} width={(cw - 0.6).toFixed(1)} height={(ch - 0.6).toFixed(1)} rx={1} fill={colour} fillOpacity={(0.06 + (0.94 * v) / mx).toFixed(2)} />
      )))}
    </svg>
  )
}
