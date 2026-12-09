import type { StreamSource } from '../../api'
import { useBrowserFps } from '../../browserFps'
import { useBrowserPlayerControls } from '../../browserPlayerControls'
import { isDrawn, ladderUrlOf } from '../../frameRates'
import { lastMediaFetch } from '../../mediaFetches'
import { useMediaOptions } from '../../useMediaOptions'
import PerformancePanel, { type Mark } from '../PerformancePanel'

/** Seconds after the last segment that its speed still describes the
 *  connection: past that the buffer is full and nothing is being fetched. */
const FRESH = 8

/** The connection's speed over the last of the server's segments, or null
 *  while none came lately. */
function linkSpeed(): number | null {
  const f = lastMediaFetch()
  return f?.segment && Date.now() - f.at < FRESH * 1000 ? f.bps : null
}

/** The performance graphs under the player, while it plays one of the
 *  server's re-encodings: at the source's rate, or drawn by AI. Open as soon
 *  as it shows: the Details toggle above it is the only fold. */
export default function BrowserPerformance({ source }: { source: StreamSource | null }) {
  const url = ladderUrlOf(source)
  const options = useMediaOptions(url ?? undefined, url !== null)
  const fps = useBrowserFps()
  const controls = useBrowserPlayerControls()

  if (!url || !controls) return null
  if (!options) return <p className="text-xs text-base-content/60">Measuring…</p>
  const rates = options.frame_rates
  const ai = rates.includes(fps) && isDrawn(fps, options.fps)

  /** What a quality needs at a rate: priced up for drawn frames as the
   *  server encodes them, by the square root of how many more there are. */
  const need = (height: number, rate: number) => {
    const bits = options.bandwidths[options.heights.indexOf(height)] ?? 0
    return isDrawn(rate, options.fps) ? bits * Math.sqrt(rate / options.fps) : bits
  }
  const name = (height: number, rate: number) => `${height}p${Math.round(rate)}`
  const marks = (): Mark[] => {
    const best = options.heights[0]
    if (!best) return []
    const height = options.heights.includes(controls.height()) ? controls.height() : best
    const now = rates.includes(fps) ? fps || options.fps : options.fps
    const fastest = Math.max(options.fps, ...rates)
    const found: Mark[] = [
      { label: `Now ${name(height, now)}`, bps: need(height, now), now: true },
      { label: `Best quality ${name(best, now)}`, bps: need(best, now) },
      { label: `Best rate ${name(height, fastest)}`, bps: need(height, fastest) },
      { label: `Best of both ${name(best, fastest)}`, bps: need(best, fastest) },
    ]
    // One line per figure: at the best quality already, two are the same.
    return found.filter((m, i) => m.bps > 0 && found.findIndex(o => o.bps === m.bps) === i)
  }

  return (
    <PerformancePanel
      bare
      url={url}
      ai={ai}
      position={controls.position}
      clientAhead={controls.bufferedAhead}
      linkSpeed={linkSpeed}
      marks={marks}
    />
  )
}
