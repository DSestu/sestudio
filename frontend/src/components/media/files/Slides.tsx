import { useEffect, useState } from 'react'
import { downloadedFrames } from '../../../api'
import { covered } from '../../../covered'

const FRAMES = 10
/** How long each frame stays, in milliseconds. */
const STAY = 800
/** How long until the page's next beat, one every STAY: every card changes frame on it.
 *  One nearer than half of that is left out: a timer can end a hair early. */
const toBeat = (now: number) => {
  const left = STAY - now % STAY
  return left < STAY / 2 ? left + STAY : left
}

/** Ten frames of a file over its cover, over and over (docs/SPEC-media.md §7,
 *  Slideshow). It starts once they are there, and stays out of the way until then. */
export default function Slides({ path, cropped, marks = true }: {
  path: string
  /** Shown in a 2:3 poster's place, by its middle. */
  cropped: boolean
  /** The ten marks at its foot, which say the place. */
  marks?: boolean
}) {
  const [url, setUrl] = useState('')
  /** How many frames were shown before this one. */
  const [step, setStep] = useState(0)

  useEffect(() => {
    const stop = new AbortController()
    let made = ''
    let timer = 0
    const show = (n: number) => {
      setUrl(made)
      setStep(n)
      // Under a menu or a sheet it waits on its frame.
      timer = window.setTimeout(() => show(covered() ? n : n + 1), toBeat(performance.now()))
    }
    const begin = async () => {
      const strip = await downloadedFrames(path, stop.signal).catch(() => null)
      if (!strip || stop.signal.aborted) return
      made = URL.createObjectURL(strip)
      const img = new Image()
      img.src = made
      await img.decode().catch(() => { /* then it fills in as it is drawn */ })
      if (stop.signal.aborted) return
      timer = window.setTimeout(show, STAY - performance.now() % STAY, 0)
    }
    void begin()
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
    <span aria-hidden="true" data-playing="" className="absolute inset-0">
      {step > 0 && <span className="absolute inset-0" style={at(step - 1)} />}
      <span key={step} className="absolute inset-0 animate-frame" style={at(step)} />
      {marks && <span className="absolute inset-x-2 bottom-2 flex gap-[3px]">
        {Array.from({ length: FRAMES }, (_, i) => (
          <span key={i} className={`h-[3px] flex-1 rounded-full shadow-[0_0_2px_#0008] ${i === step % FRAMES ? 'bg-white' : 'bg-white/40'}`} />
        ))}
      </span>}
    </span>
  )
}
