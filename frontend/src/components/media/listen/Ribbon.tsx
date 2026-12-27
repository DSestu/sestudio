import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Span } from '../../../api'
import { clock } from '../../../browsePath'
import { NUDGE } from '../../../listen'
import { drawRibbon, drawShape } from './draw'

/** Width of the note over a ribbon, in px. */
const TIP = 290

/** A file from left to right. With *onSeek* it is the seek bar; without, a finger
 *  or the mouse along it only shows what is said there. */
export default function Ribbon({ bands, shape, read, duration, at, label, onSeek, preview, dim = true, className = 'h-10' }: {
  bands: number[][]
  /** How loud it is all along, drawn in place of voices. */
  shape?: number[]
  read: Span[]
  duration: number
  /** Where it plays; left out for a file that is not playing. */
  at?: number
  label: string
  onSeek?: (t: number) => void
  /** What is said at a second of it. */
  preview?: (t: number) => ReactNode
  /** What is not played yet is dimmed. */
  dim?: boolean
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [tip, setTip] = useState<{ t: number; x: number; top: number; bottom: number } | null>(null)

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const draw = () => shape ? drawShape(c, shape) : drawRibbon(c, bands, read, duration)
    const sized = new ResizeObserver(draw) // draws the first time too
    sized.observe(c)
    return () => sized.disconnect()
  }, [bands, shape, read, duration])

  const timeAt = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration
  }
  const look = (e: PointerEvent) => {
    if (!duration || !preview || (e.pointerType !== 'mouse' && !e.buttons)) return
    const r = box.current!.getBoundingClientRect()
    setTip({ t: timeAt(e), x: e.clientX, top: r.top, bottom: r.bottom })
  }
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -NUDGE, ArrowRight: NUDGE, PageDown: -60, PageUp: 60 }[e.key]
    const to = by ? (at ?? 0) + by : e.key === 'Home' ? 0 : e.key === 'End' ? duration : null
    if (to === null || !onSeek) return
    e.preventDefault()
    e.stopPropagation()
    onSeek(Math.max(0, Math.min(duration, to)))
  }
  const share = at !== undefined && duration ? Math.min(1, at / duration) : 0
  return (
    <div
      ref={box}
      {...(onSeek ? {
        role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': Math.round(duration),
        'aria-valuenow': Math.round(at ?? 0), 'aria-valuetext': `${clock(at ?? 0)} of ${clock(duration)}`, onKeyDown: keys,
      } : { role: 'img', 'aria-label': label })}
      onPointerDown={e => { if (onSeek) e.currentTarget.setPointerCapture(e.pointerId); look(e) }}
      onPointerMove={look}
      onPointerUp={e => { if (onSeek && duration && e.button === 0) onSeek(timeAt(e)); if (e.pointerType !== 'mouse') setTip(null) }}
      onPointerCancel={() => setTip(null)}
      onPointerLeave={() => setTip(null)}
      className={`relative min-w-0 touch-pan-y rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${onSeek ? 'cursor-pointer before:absolute before:inset-x-0 before:-inset-y-1' : ''} ${className}`}
      style={{ '--t': `${share * 100}%` } as CSSProperties}
    >
      <canvas ref={canvas} aria-hidden="true" className={`absolute inset-0 h-full w-full ${dim ? 'rib-flat' : ''}`} />
      {at !== undefined && <i aria-hidden="true" className="absolute -inset-y-0.5 left-(--t) -ml-px w-0.5 rounded-sm bg-white" />}
      {tip && preview && createPortal(
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[65] rounded-xl bg-[hsl(205_50%_17%/.97)] px-3.5 py-2.5 text-[14.5px]/[1.4] text-pretty shadow-[inset_0_0_0_1px_rgb(255_255_255/.08),0_10px_30px_rgb(0_0_0/.45)]"
          style={{
            width: TIP, left: Math.max(8, Math.min(innerWidth - TIP - 8, tip.x - TIP / 2)),
            ...(tip.top > 150 ? { bottom: innerHeight - tip.top + 10 } : { top: tip.bottom + 10 }),
          }}
        >
          <span className="mb-0.5 block text-xs tabular-nums text-base-content/70">{clock(tip.t)}</span>
          {preview(tip.t)}
        </div>,
        document.body,
      )}
    </div>
  )
}
