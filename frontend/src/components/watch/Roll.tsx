import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animate, EASE_IN } from '../../motion'

/**
 * One line of text that changes with motion. `fade` fades the new text in;
 * `roll` sends the old line up and out while the new one comes in from below
 * (out 160ms ease-in, in 220ms after 40ms). `k` names the text: a new `k` is a
 * change, the same `k` with fresh children is not.
 */
export default function Roll({ k, mode, children, className = '' }: {
  k: string; mode: 'fade' | 'roll'; children: ReactNode; className?: string
}) {
  const [shown, setShown] = useState<{ k: string; node: ReactNode }>({ k, node: children })
  const [ghost, setGhost] = useState<{ k: string; node: ReactNode } | null>(null)
  const [changed, setChanged] = useState<string | null>(null)
  if (shown.k !== k) {
    setShown({ k, node: children })
    setGhost(mode === 'roll' ? shown : null)
    setChanged(k)
  }
  const cur = useRef<HTMLSpanElement>(null)
  const old = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (changed === null) return
    if (mode === 'fade') { animate(cur.current, [{ opacity: 0 }, { opacity: 1 }], 160); return }
    animate(cur.current, [{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220, { delay: 40 })
    const a = animate(old.current, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-100%)', opacity: 0 }], 160, { ease: EASE_IN, fill: 'forwards' })
    const t = window.setTimeout(() => setGhost(null), a ? 160 : 0)
    return () => clearTimeout(t)
    // Runs once per change of text; `mode` is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changed])
  return (
    <span className={`relative block overflow-hidden ${className}`}>
      <span ref={cur} key={k} className="block truncate">{children}</span>
      {ghost && <span ref={old} key={`g:${ghost.k}`} aria-hidden="true" className="absolute inset-0 block truncate">{ghost.node}</span>}
    </span>
  )
}
