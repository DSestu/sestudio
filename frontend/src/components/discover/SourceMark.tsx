import { useEffect, useRef, useState } from 'react'
import type { SourceCheck } from '../../api'
import { askSources, knownSources } from './sourceQueue'

/**
 * Over a poster: how many of your sources have the title. It asks once the
 * poster is on screen, and gives up its turn when it scrolls away first. A
 * title no source has is dimmed, never hidden or moved.
 */
export default function SourceMark({ title, year, film, onSilent }: {
  title: string
  year: number
  film: boolean
  /** The names of the sources that didn't answer. */
  onSilent: (names: string[]) => void
}) {
  const [answer, setAnswer] = useState<SourceCheck | null | undefined>(() => knownSources({ title, year, film }))
  const box = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (answer !== undefined || !box.current) return
    let drop: (() => boolean) | null = null
    let gone = false
    const seen = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !drop) {
        drop = askSources({
          title, year, film,
          done: a => {
            if (gone) return
            setAnswer(a)
            if (a?.silent.length) onSilent(a.silent.map(s => s.name))
          },
        })
      } else if (!e.isIntersecting && drop?.()) drop = null
    })
    seen.observe(box.current)
    return () => { gone = true; seen.disconnect(); drop?.() }
  }, [answer, title, year, film, onSilent])

  // Nobody answered: nothing can be said about this title.
  const none = answer === null || (answer && answer.checked === answer.silent.length)
  const n = answer?.found.length ?? 0
  const missing = answer && !none && n === 0
  return (
    <span ref={box} className={`absolute inset-0 z-[5] flex items-end p-1.5 transition-colors duration-150 ${missing ? 'bg-base-100/65' : ''}`}>
      {!none && (
        <span
          className={`inline-flex items-center gap-1 rounded-full bg-base-100/90 px-2 py-0.5 text-[11px] font-semibold ${
            n > 0 ? 'text-success' : 'text-base-content/80'
          }`}
        >
          {n > 0 && (
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
          {answer === undefined ? 'Checking…' : n > 0 ? `${n} source${n > 1 ? 's' : ''}` : 'Not found'}
        </span>
      )}
    </span>
  )
}
