import { useRef } from 'react'

/** Lifting the finger that was held is no click, on the row nor on what opened under it. */
function noClickOnLift() {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation() }
  const lifted = () => {
    removeEventListener('pointerup', lifted, true)
    removeEventListener('pointercancel', lifted, true)
    // The click comes right after the lift, when there is one.
    setTimeout(() => removeEventListener('click', stop, true), 80)
  }
  addEventListener('click', stop, true)
  addEventListener('pointerup', lifted, true)
  addEventListener('pointercancel', lifted, true)
}

/** What a button standing for a row does: opens it, or ticks it while selecting. A
 *  finger held on it starts selecting with it. */
export function useRowPress({ canPick, selecting, tick, wide, onSelecting, onPick, onOpen }: {
  canPick: boolean
  selecting: boolean
  tick: boolean | 'part'
  wide: boolean
  onSelecting: () => void
  onPick: (on: boolean) => void
  onOpen: () => void
}) {
  const timer = useRef(0)
  const from = useRef({ x: 0, y: 0 })
  const release = () => clearTimeout(timer.current)
  return {
    onClick: () => {
      if (selecting && canPick) onPick(tick !== true)
      else onOpen()
    },
    onPointerDown: (e: React.PointerEvent) => {
      from.current = { x: e.clientX, y: e.clientY }
      if (e.pointerType !== 'touch' || selecting || !canPick) return
      timer.current = window.setTimeout(() => {
        noClickOnLift()
        onSelecting()
        onPick(true)
      }, 450)
    },
    // A finger that moves is scrolling or changing tab, not holding.
    onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 10) release() },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
    onContextMenu: (e: React.MouseEvent) => { if (!wide) e.preventDefault() },
  }
}
