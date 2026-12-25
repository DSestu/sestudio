import { useRef } from 'react'
import { around, edgeColours, ownColours, TINY, type Place } from '../../aiAura'
import { useBrowserPlayerControls } from '../../browserPlayerControls'
import AiAura from '../AiAura'

/** The picture is read again this often; the light follows it smoothly between. */
const READ_MS = 100
const UNLIT = { on: false, jumped: false, behind: false }

/**
 * The light around the player while AI frames are on screen, in the colours of
 * the picture's own edge. On the page it goes round *box*; in full screen it
 * only has the picture's black bars, and settles low there.
 */
export default function PictureAura({ box, full = false, className }: {
  /** The player's frame; the light's host shares its top left corner. */
  box: () => HTMLElement | null
  full?: boolean
  className?: string
}) {
  const controls = useBrowserPlayerControls()
  const lit = { ...(controls?.light ?? UNLIT), paused: controls?.isPaused ?? true, full }

  const place = (): Place | null => {
    const el = box(), video = el?.querySelector('video')
    if (!el || !video || (!full && document.fullscreenElement)) return null
    const r = el.getBoundingClientRect(), reach = r.width < 700 ? 0.62 : 1
    if (!full) {
      // From the frame's own corner, as far as the window's sides.
      return around(
        { left: 0, top: 0, right: r.width, bottom: r.height }, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, reach,
        { left: -r.left, top: -Infinity, right: document.documentElement.clientWidth - r.left, bottom: Infinity },
      )
    }
    const scale = Math.min(r.width / video.videoWidth, r.height / video.videoHeight)
    if (!isFinite(scale)) return null
    const w = video.videoWidth * scale, h = video.videoHeight * scale, x = (r.width - w) / 2, y = (r.height - h) / 2
    // A pixel over the picture: its edge falls between two.
    return around({ left: x + 1, top: y + 1, right: x + w - 1, bottom: y + h - 1 }, 0, reach * 1.3, { left: 0, top: 0, right: r.width, bottom: r.height })
  }

  const tiny = useRef<CanvasRenderingContext2D | null>(null)
  const read = useRef<{ at: number; ring: Float32Array | null }>({ at: -Infinity, ring: null })
  const colours = () => {
    const now = performance.now()
    if (now - read.current.at < READ_MS) return read.current.ring
    const video = box()?.querySelector('video')
    if (!video || video.readyState < 2) return read.current.ring
    tiny.current ??= Object.assign(document.createElement('canvas'), { width: TINY.w, height: TINY.h })
      .getContext('2d', { willReadFrequently: true })
    read.current.at = now
    try {
      tiny.current!.drawImage(video, 0, 0, TINY.w, TINY.h)
      read.current.ring = edgeColours(tiny.current!.getImageData(0, 0, TINY.w, TINY.h).data)
    } catch { // a picture from another site may not be read
      read.current.ring = ownColours()
    }
    return read.current.ring
  }

  return <AiAura lit={lit} place={place} colours={colours} className={className} />
}
