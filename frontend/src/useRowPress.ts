import { useRef } from 'react'

/** What a button standing for a row does: opens it, or ticks it while selecting. A
 *  finger held on it starts selecting with it, and its click is then swallowed. */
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
  const held = useRef(false)
  const release = () => clearTimeout(timer.current)
  return {
    onClick: () => {
      if (held.current) { held.current = false; return }
      if (selecting && canPick) onPick(tick !== true)
      else onOpen()
    },
    onPointerDown: (e: React.PointerEvent) => {
      held.current = false
      if (e.pointerType !== 'touch' || selecting || !canPick) return
      timer.current = window.setTimeout(() => {
        held.current = true
        onSelecting()
        onPick(true)
      }, 450)
    },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
    onContextMenu: (e: React.MouseEvent) => { if (!wide) e.preventDefault() },
  }
}
