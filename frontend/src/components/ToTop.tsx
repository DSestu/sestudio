import { useEffect, useState } from 'react'

/** Back to the top of a long page, once more than a screen of it is above. */
export default function ToTop({ overBar }: { /** A playing, casting or selection bar is up. */ overBar: boolean }) {
  const [far, setFar] = useState(false)
  useEffect(() => {
    const look = () => setFar(window.scrollY > window.innerHeight)
    look()
    window.addEventListener('scroll', look, { passive: true })
    return () => window.removeEventListener('scroll', look)
  }, [])
  return (
    <button
      type="button"
      inert={!far}
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
      aria-label="Back to the top"
      title="Back to the top"
      className={`fixed z-30 right-3 md:right-6 grid place-items-center size-12 rounded-full glass text-base-content/80 hover:text-base-content active:scale-92 transition-[opacity,scale,color] duration-150 motion-reduce:transition-none ${
        overBar
          ? 'bottom-[calc(var(--dock-clear)+4.75rem+var(--music-bar,0rem))] md:bottom-[calc(8.5rem+var(--music-bar,0rem))]'
          : 'bottom-[calc(var(--dock-clear)+0.5rem+var(--music-bar,0rem))] md:bottom-[calc(1.5rem+var(--music-bar,0rem))]'
      } ${far ? '' : 'opacity-0 pointer-events-none'}`}
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
    </button>
  )
}
