import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MusicTrack } from '../../../musicLibrary'
import type { Facts, TrackFacts } from './facts'
import { silhouette, trackColor, type Colour } from './sigil'
import { fitTape, HEAD_H, LABEL_H, MARGIN, MARK_COLOR, TAPE_H, TRACK_H, type TapeGroup } from './tapeLayout'

/** How wide a pinned group header may be. */
const PIN_W = 260

// The tape (SPEC-music-library §2.4): every track in view as a sigil, width by length, grouped
// like the explorer, with a header per group; a minimap above; wheel scrolls sideways.

import type { Join } from './blendOrder'
import { carryProps } from './carry'
import { clearSelection, clickSelect, getSelection, selectIds } from './selection'
import type { Laid } from './tapeLayout'
import { nextTapeIndex, TYPEAHEAD_MS, typeAhead } from './tapeKeys'
import { Ic } from './icons'


export default function Tape({ groups, facts, colour, joins, selectedId, playingId, onSelect, onPlay, onGroup, hoverProps, picked, folded = false, onFold }: {
  groups: TapeGroup[]
  facts: Facts
  colour: Colour
  /** Best blend: the join after each track of the one group, in order. */
  joins?: Join[]
  selectedId?: string
  playingId?: string
  onSelect: (t: MusicTrack) => void
  onPlay: (t: MusicTrack) => void
  /** A group header's Play, Shuffle and Add to queue. */
  onGroup?: { play: (ts: MusicTrack[]) => void; shuffle: (ts: MusicTrack[]) => void; queue: (ts: MusicTrack[], name: string) => void }
  hoverProps?: (t: MusicTrack) => object
  /** The tracks selected on the tape. */
  picked: ReadonlySet<string>
  /** Folded to its minimap, to give a list below the room (SPEC-music-queue-room): the rows keep their
   *  width and scroll, a line says what is hidden, and the minimap or that line unfolds it. */
  folded?: boolean
  /** Fold (true) or unfold (false) by hand; absent, the tape has no fold. */
  onFold?: (fold: boolean) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [scroll, setScroll] = useState({ left: 0, inner: 1 })
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const layout = useMemo(() => fitTape(groups, width || 1200, !!joins), [groups, width, joins])
  const innerW = Math.max(width, layout.end + 40)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); el.scrollBy({ left: e.deltaY * 1.4 }) }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  const onScroll = () => { const el = scroller.current; if (el) setScroll({ left: el.scrollLeft, inner: el.scrollWidth || 1 }) }
  useEffect(onScroll, [innerW])
  const jump = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scroller.current
    if (!el) return
    const r = e.currentTarget.getBoundingClientRect()
    el.scrollLeft = ((e.clientX - r.left) / r.width) * el.scrollWidth - el.clientWidth / 2
  }
  const ids = useMemo(() => layout.items.map(l => l.t.id), [layout])
  const pickedTracks = useMemo(() => layout.items.filter(l => picked.has(l.t.id)).map(l => l.t), [layout, picked])
  const box = useBoxSelect(scroller, inner, layout.items, ids)
  // One tab stop on the tape: the selected track, else the first; arrows move along it (§6 keyboard).
  const stop = Math.max(0, layout.items.findIndex(l => l.t.id === selectedId))
  const typed = useRef({ text: '', at: 0 })
  const focusAt = (i: number) => {
    const next = inner.current?.querySelectorAll<HTMLElement>('[data-tape-track]')?.[i]
    next?.focus()
    next?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const trackKey = (e: React.KeyboardEvent, i: number) => {
    const t = layout.items[i].t
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      clickSelect('tape', t.id, ids, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey })
      onSelect(t)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const el = scroller.current
    const page = el ? layout.items.filter(l => l.x + l.w > el.scrollLeft && l.x < el.scrollLeft + el.clientWidth).length : 0
    const letter = e.key.length === 1
    // "p" jumps to the playing track unless it continues a prefix being typed.
    const building = letter && typed.current.text !== '' && e.timeStamp - typed.current.at < TYPEAHEAD_MS
    if (letter && (building || e.key.toLowerCase() !== 'p')) typed.current = typeAhead(typed.current, e.key, e.timeStamp)
    const key = building ? '' : e.key
    const next = nextTapeIndex(key, i, layout.items.map(l => l.t.title), page, layout.items.findIndex(l => l.t.id === playingId), letter ? typed.current.text : '')
    if (next === null) return
    e.preventDefault()
    focusAt(next)
  }
  const MW = 1000
  const maxLeft = Math.max(0, scroll.inner - width)
  const winX = (scroll.left / scroll.inner) * 100
  const winW = Math.min(100, (width / scroll.inner) * 100)
  return (
    <div className="flex flex-col gap-1.5">
      {/* Minimap: every track in view, height = energy; the window is the visible part. */}
      <div className="flex items-center gap-1">
      <div
        onClick={e => { if (folded) onFold?.(false); jump(e) }}
        role="slider"
        aria-label="Position in the tape"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(maxLeft > 0 ? (scroll.left / maxLeft) * 100 : 0)}
        tabIndex={0}
        onKeyDown={e => {
          const el = scroller.current
          if (!el || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
          e.preventDefault()
          el.scrollLeft += (e.key === 'ArrowRight' ? 1 : -1) * 0.05 * (el.scrollWidth - el.clientWidth)
        }}
        className="relative mx-1 h-6.5 min-w-0 flex-1 cursor-pointer overflow-hidden rounded-md bg-white/4 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <svg viewBox={`0 0 ${MW} 26`} preserveAspectRatio="none" className="block size-full">
          {layout.items.map(l => {
            const f = facts(l.t.id)
            const e = f.energy ?? 5
            return <rect key={l.t.id} x={(l.x / innerW) * MW} y={26 - (e / 100) * 22} width={Math.max(0.8, (l.w / innerW) * MW - 0.3)} height={(e / 100) * 22} fill={trackColor(f, colour)} fillOpacity=".8" />
          })}
        </svg>
        <span className="absolute inset-y-0 rounded-md bg-white/15 outline-1 outline-white/40" style={{ left: `${winX}%`, width: `${winW}%` }} />
      </div>
      {onFold && !folded && <button onClick={() => onFold(true)} aria-label="Fold the tape" title="Fold the tape" className="grid size-7 shrink-0 place-items-center rounded-md text-base-content/65 hover:bg-white/8"><Ic name="down" size={13} width={2} className="rotate-180" /></button>}
      </div>
      {folded && (() => {
        const at = [...layout.heads].reverse().find(h => h.x <= scroll.left + 1) ?? layout.heads[0]
        return (
          <div className="flex items-center gap-2 px-1 text-xs text-base-content/65">
            <span className="min-w-0 truncate">{at ? `${at.head || at.name} · ${at.tracks.length} ${at.tracks.length === 1 ? 'track' : 'tracks'} · ` : ''}tape folded</span>
            <span className="flex-1" />
            <button onClick={() => onFold?.(false)} className="shrink-0 rounded-md px-1.5 py-1 text-base-content underline decoration-white/30 underline-offset-2 hover:bg-white/8">Show the tape</button>
          </div>
        )
      })()}
      <div ref={scroller} onScroll={onScroll} onPointerEnter={box.enter} onPointerLeave={box.leave} inert={folded} className="relative overflow-x-auto overflow-y-hidden no-scrollbar" style={{ height: folded ? 0 : TAPE_H }}>
        <div ref={inner} onPointerDown={e => box.down(e, picked)} className="relative select-none" style={{ width: innerW, height: TAPE_H }}>
          {box.rect && <span className="pointer-events-none absolute z-10 rounded border border-primary/60 bg-primary/10" style={box.rect} />}
          {!layout.items.length && <p className="absolute inset-x-0 top-20 text-center text-sm text-base-content/65">Nothing here.</p>}
          {layout.heads.map((h, i) => {
            // The header stays pinned at the left edge while its group is in view, then leaves with it.
            const end = h.x + h.maxW - 10
            const pinW = Math.min(PIN_W, end - h.x)
            const left = Math.max(h.x, Math.min(scroll.left + MARGIN, end - pinW))
            const pinned = left > h.x
            const showHead = pinned || h.head !== layout.heads[i - 1]?.head
            return (
              <div key={h.key} className="contents">
                <span className="absolute w-px bg-white/15" style={{ left: h.x - 12, top: 48, height: 128 }} />
              <div {...carryProps(h.tracks, h.name || h.head)} className={`absolute flex cursor-grab items-end gap-2 ${pinned ? 'z-10 rounded-lg bg-base-100/85 pr-2 backdrop-blur-sm' : ''}`} style={{ left, top: 12, maxWidth: end - left + 10 }} title="Drag the group into the open playlist">
                <div className="min-w-0">
                  <span className="block h-7 truncate text-[22px] font-semibold tracking-tight leading-7 text-base-content/70">{showHead ? h.head : ''}</span>
                  <b className="block truncate text-[13px] font-semibold">{h.name}</b>
                  <small className="block truncate text-xs text-base-content/65">{headLine(h.tracks, facts)}</small>
                </div>
                {onGroup && end - left > 200 && <GroupTools name={h.name && h.name !== 'Top level' ? h.name : h.head} tracks={h.tracks} on={onGroup} />}
              </div>
              </div>
            )
          })}
          {layout.items.map((l, i) => {
            const f = facts(l.t.id)
            const c = trackColor(f, colour)
            const sel = l.t.id === selectedId
            const on = picked.has(l.t.id)
            const j = joins?.[i]
            return (
              <div key={l.t.id} className="contents">
                <div
                  data-tape-track={l.t.id}
                  {...(on ? carryProps(pickedTracks, pickedTracks.length > 1 ? `${pickedTracks.length} tracks` : l.t.title) : {})}
                  {...hoverProps?.(l.t)}
                  onClick={e => { if (box.consumeClick()) return; clickSelect('tape', l.t.id, ids, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey }); onSelect(l.t) }}
                  onDoubleClick={() => onPlay(l.t)}
                  role="button"
                  aria-label={name(l.t, f)}
                  aria-current={l.t.id === playingId ? 'true' : undefined}
                  aria-pressed={on}
                  tabIndex={i === stop ? 0 : -1}
                  onKeyDown={e => trackKey(e, i)}
                  title={l.t.title}
                  className={`absolute cursor-pointer rounded-lg hover:bg-white/8 focus-visible:outline-2 focus-visible:outline-primary ${on ? 'bg-primary/12' : ''} ${l.t.id === playingId ? 'ring-2 ring-primary' : on ? 'ring-1 ring-primary/60' : ''} ${sel ? 'outline-1.5 outline-offset-2 outline-base-content' : ''}`}
                  style={{ left: l.x, top: HEAD_H + 12, width: l.w, height: TRACK_H + LABEL_H + 6 }}
                >
                  {l.t.id === playingId && <span className="absolute -top-2 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-primary" />}
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-x-0.5 top-0 w-[calc(100%-4px)]" style={{ height: TRACK_H }} aria-hidden="true">
                    <path d={silhouette(f.curve, 0, 100, 96, 50)} fill={c} fillOpacity=".85" />
                  </svg>
                  <span className={`absolute inset-x-0.5 truncate text-xs ${sel ? 'text-base-content' : 'text-base-content/65'}`} style={{ top: TRACK_H + 4 }}>{l.t.title}</span>
                </div>
                {j && i < layout.items.length - 1 && (
                  <i className="absolute size-2.5 rotate-45 rounded-[1px] border border-base-100" style={{ left: l.x + l.w + 3, top: HEAD_H + 12 + TRACK_H / 2, transform: 'translate(-50%,-50%) rotate(45deg)', background: MARK_COLOR[j.mark] }} title={`${Math.round(j.blend * 100)} blend`} />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** "title, artist, mood, N BPM", the parts that are known. */
function name(t: MusicTrack, f: TrackFacts): string {
  return [t.title, t.artist, f.mood?.word, f.bpm ? `${Math.round(f.bpm)} BPM` : ''].filter(Boolean).join(', ')
}

/** `n · length · bpm range` under a group's name. */
/** Play, Shuffle and Add to queue on a group header: the whole group in one tap. */
function GroupTools({ name, tracks, on }: { name: string; tracks: MusicTrack[]; on: NonNullable<Parameters<typeof Tape>[0]['onGroup']> }) {
  const btn = 'grid size-8 shrink-0 place-items-center rounded-[10px] cursor-pointer'
  return (
    <div className="flex shrink-0 gap-1 pb-0.5" onPointerDown={e => e.stopPropagation()} draggable={false} onDragStart={e => { e.preventDefault(); e.stopPropagation() }}>
      <button onClick={() => on.play(tracks)} aria-label={`Play ${name}`} title="Play" className={`${btn} bg-primary text-primary-content hover:brightness-110`}><Ic name="play" size={13} /></button>
      <button onClick={() => on.shuffle(tracks)} aria-label={`Shuffle ${name}`} title="Shuffle" className={`${btn} bg-white/8 hover:bg-white/14`}><Ic name="shuffle" size={14} /></button>
      <button onClick={() => on.queue(tracks, name)} aria-label={`Add ${name} to the queue`} title="Add to queue" className={`${btn} bg-white/8 hover:bg-white/14`}><Ic name="plus" size={14} width={2.2} /></button>
    </div>
  )
}

function headLine(ts: MusicTrack[], facts: Facts): string {
  const secs = ts.reduce((s, t) => s + t.duration, 0)
  const m = Math.round(secs / 60)
  const dur = m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`
  const b = ts.map(t => facts(t.id).bpm).filter((x): x is number => !!x)
  const bpm = b.length ? (Math.min(...b) === Math.max(...b) ? `${Math.round(b[0])} bpm` : `${Math.round(Math.min(...b))}–${Math.round(Math.max(...b))} bpm`) : ''
  return [String(ts.length), dur, bpm].filter(Boolean).join(' · ')
}

const EDGE = 40
const DRAG_PX = 4

/**
 * Box select (§2.4): press and drag from empty space or an unselected track draws a box and
 * selects what it covers (Ctrl/⌘ adds); the tape scrolls when the box reaches an edge.
 * Ctrl/⌘-A selects what is in view while the pointer is over the tape; Esc clears.
 */
function useBoxSelect(scroller: React.RefObject<HTMLDivElement | null>, inner: React.RefObject<HTMLDivElement | null>, items: Laid[], ids: string[]) {
  const [rect, setRect] = useState<React.CSSProperties | null>(null)
  const over = useRef(false)
  const boxed = useRef(false)
  const latest = useRef({ items, ids })
  useEffect(() => { latest.current = { items, ids } }, [items, ids])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')
      if (typing) return
      if (e.key === 'Escape') clearSelection()
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && over.current) {
        e.preventDefault()
        selectIds('tape', latest.current.ids)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const down = (e: React.PointerEvent, picked: ReadonlySet<string>) => {
    if (e.button !== 0 || e.pointerType === 'touch') return
    const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-tape-track]')
    if (hit && picked.has(hit.dataset.tapeTrack!)) return // a selected track drags the selection
    if ((e.target as HTMLElement).closest('[draggable="true"]') && !hit) return // a group header drags its group
    const el = scroller.current, box = inner.current
    if (!el || !box) return
    const add = e.ctrlKey || e.metaKey
    const base = add ? [...(getSelection().scope === 'tape' ? getSelection().ids : [])] : []
    const at = (cx: number, cy: number) => { const r = box.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top } }
    const start = at(e.clientX, e.clientY)
    let last = { cx: e.clientX, cy: e.clientY }
    let active = false
    let raf = 0
    const update = () => {
      const p = at(last.cx, last.cy)
      const x0 = Math.min(start.x, p.x), x1 = Math.max(start.x, p.x), y0 = Math.min(start.y, p.y), y1 = Math.max(start.y, p.y)
      setRect({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
      const top = HEAD_H + 12, bottom = top + TRACK_H + LABEL_H
      const inside = y1 >= top && y0 <= bottom ? latest.current.items.filter(l => l.x + l.w >= x0 && l.x <= x1).map(l => l.t.id) : []
      selectIds('tape', [...base, ...inside])
    }
    const edgeScroll = () => {
      const r = el.getBoundingClientRect()
      const step = last.cx < r.left + EDGE ? -14 : last.cx > r.right - EDGE ? 14 : 0
      if (step) { el.scrollLeft += step; update() }
      raf = requestAnimationFrame(edgeScroll)
    }
    const move = (ev: PointerEvent) => {
      last = { cx: ev.clientX, cy: ev.clientY }
      if (!active && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < DRAG_PX) return
      if (!active) { active = true; raf = requestAnimationFrame(edgeScroll) }
      update()
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      cancelAnimationFrame(raf)
      setRect(null)
      boxed.current = active
      if (!active && !hit) clearSelection()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return {
    rect,
    down,
    enter: () => { over.current = true },
    leave: () => { over.current = false },
    /** A box ends with a click on what it started on: swallow that one. */
    consumeClick: () => { const b = boxed.current; boxed.current = false; return b },
  }
}
