import type { CSSProperties, Ref } from 'react'

/**
 * What marks the open tab of a strip of equal tabs, gliding from one to the next: the app's
 * one tab motion (`.tab-pill` in index.css). First child of a `relative` strip whose tabs are
 * `relative`. `--pad` and `--gap` in *className* are the strip's own, 3px and none by default.
 */
export default function TabPill({ at, of, className = 'rounded-[9px] bg-primary/24', ref }: {
  /** The open tab, counted from the left. */
  at: number
  of: number
  className?: string
  /** For useSwipeTabs, whose finger moves it. */
  ref?: Ref<HTMLElement>
}) {
  return <span ref={ref} aria-hidden="true" className={`tab-pill ${className}`} style={{ '--pill-l': at, '--pill-r': at + 1, '--tabs': of } as CSSProperties} />
}
