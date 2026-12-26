import { useEffect, useRef, useState } from 'react'
import { downloadedFrames } from '../../../api'
import { covered } from '../../../covered'

const FRAMES = 10
/** How long each frame stays, in milliseconds. */
const STAY = 800
/** As long as the cover's return, below. */
const FADE = 180
/** How long until the page's next beat, one every STAY: every card changes frame on it.
 *  One nearer than half of that is left out, for a frame just shown. */
const toBeat = (now: number) => {
  const left = STAY - now % STAY
  return left < STAY / 2 ? left + STAY : left
}

/** Ten frames of a file over its cover, one after the other (docs/SPEC-media.md §7,
 *  Slideshow). It starts once they are there, and stays out of the way until then. */
export default function Slides({ path, once, onOver, cropped }: {
  path: string
  /** One time through, then the cover again; else over and over. */
  once: boolean
  /** The cover is back. */
  onOver: () => void
  /** Shown in a 2:3 poster's place, by its middle. */
  cropped: boolean
}) {
  const [url, setUrl] = useState('')
  /** How many frames were shown before this one. */
  const [step, setStep] = useState(0)
  const [over, setOver] = useState(false)

  // A mouse can come onto a card that is already playing: it goes on from there.
  const now = useRef({ once, onOver })
  useEffect(() => { now.current = { once, onOver } })

  useEffect(() => {
    const stop = new AbortController()
    let made = ''
    let timer = 0
    const show = (n: number) => {
      if (covered() || (now.current.once && n >= FRAMES)) {
        setOver(true)
        timer = window.setTimeout(() => now.current.onOver(), FADE)
        return
      }
      setUrl(made)
      setStep(n)
      timer = window.setTimeout(show, toBeat(performance.now()), n + 1)
    }
    const begin = async () => {
      const strip = await downloadedFrames(path, stop.signal).catch(() => null)
      if (!strip || stop.signal.aborted) return
      made = URL.createObjectURL(strip)
      const img = new Image()
      img.src = made
      await img.decode().catch(() => { /* then it fills in as it is drawn */ })
      if (stop.signal.aborted) return
      // Under a mouse it answers at once, and falls in step from its second frame.
      if (now.current.once) timer = window.setTimeout(show, STAY - performance.now() % STAY, 0)
      else show(0)
    }
    // A mouse only crossing the card asks for nothing.
    timer = window.setTimeout(begin, now.current.once ? 0 : 150)
    return () => { stop.abort(); clearTimeout(timer); URL.revokeObjectURL(made) }
  }, [path])

  if (!url) return null
  // How many times wider a frame is than the place it is seen through.
  const wide = cropped ? 16 / 9 / (2 / 3) : 1
  const at = (n: number) => ({
    backgroundImage: `url(${url})`,
    backgroundSize: `${FRAMES * wide * 100}% 100%`,
    backgroundPositionX: `${((n % FRAMES) * wide + (wide - 1) / 2) / (FRAMES * wide - 1) * 100}%`,
  })
  return (
    <span aria-hidden="true" data-playing={over ? undefined : ''} className={`absolute inset-0 transition-opacity duration-[180ms] ${over ? 'opacity-0' : ''}`}>
      {step > 0 && <span className="absolute inset-0" style={at(step - 1)} />}
      <span key={step} className="absolute inset-0 animate-frame" style={at(step)} />
      <span className="absolute inset-x-2 bottom-2 flex gap-[3px]">
        {Array.from({ length: FRAMES }, (_, i) => (
          <span key={i} className={`h-[3px] flex-1 rounded-full shadow-[0_0_2px_#0008] ${i === step % FRAMES ? 'bg-white' : 'bg-white/40'}`} />
        ))}
      </span>
    </span>
  )
}
