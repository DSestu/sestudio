import { useEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { around, layRound, ownColours, posterColours, type Lit, type Place } from '../../aiAura'
import AiAura from '../AiAura'

const RADIUS = 16
/** One slow turn of the colours round the controls. */
const TURN_S = 83

/** The phone dock, which the bar joins into one glass object (the desktop rail's nav has the same label). */
const dock = () => [...document.querySelectorAll<HTMLElement>('nav[aria-label="Primary"]')]
  .map(n => n.getBoundingClientRect()).find(r => r.width > 0)

/**
 * The light around the casting controls while the TV plays AI frames. The film
 * is on the TV, so its colours are the *poster*'s strongest ones.
 */
export default function CastAura({ lit, bar, panel, poster, over }: {
  lit: Lit
  bar: RefObject<HTMLElement | null>
  /** In the panel the bar opens, which the light goes round while there is one. */
  panel: RefObject<HTMLElement | null>
  poster: string | undefined
  /** Above the phone's sheets. */
  over: boolean
}) {
  const palette = useRef<number[][] | null>(null)
  useEffect(() => {
    palette.current = null
    if (!poster) return
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const c = Object.assign(document.createElement('canvas'), { width: 60, height: 90 }).getContext('2d')!
      c.drawImage(img, 0, 0, 60, 90)
      palette.current = posterColours(c.getImageData(0, 0, 60, 90).data)
    }
    img.src = poster // one its site won't let us read keeps the light violet
    return () => { img.onload = null }
  }, [poster])

  const place = (): Place | null => {
    const b = bar.current?.getBoundingClientRect()
    if (!b) return null
    const p = panel.current?.closest('[role=dialog]')?.getBoundingClientRect(), d = dock()
    const joined = !p && d && Math.abs(d.top - b.bottom) < 3
    const w = document.documentElement.clientWidth, h = window.innerHeight
    return around(
      p ?? { left: b.left, top: b.top, right: b.right, bottom: joined ? d.bottom : b.bottom },
      RADIUS, (p ?? b).width < 700 ? 0.55 : 0.75, { left: 0, top: 0, right: w, bottom: h },
    )
  }
  const colours = (time: number) => (palette.current ? layRound(palette.current, time / TURN_S) : ownColours())

  // Out of the bar's own box, which moves by a transform. Light only: it never hides the page.
  return createPortal(
    <AiAura lit={lit} place={place} colours={colours} className={`fixed left-0 top-0 mix-blend-screen ${over ? 'z-[61]' : 'z-[38]'}`} />, document.body,
  )
}
