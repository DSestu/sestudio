import { useState } from 'react'
import type { MediaOptions } from '../../api'
import { isDrawn } from '../../frameRates'
import { cellTrouble, type Cell } from '../../perfMatrix'
import { choicesOf } from '../../playbackChoices'
import type { Choice } from '../Segments'

/** Every quality and frame rate on offer for one screen, what picking each does,
 *  and the one pointed at. */
export function usePictureChoices({ options, quality, fps, qualities: playingHeights, playing, link, live: drawing, setQuality, setFps, auto }: {
  options: MediaOptions | null
  /** undefined for the source's own, 0 for Auto, else a height. */
  quality: number | undefined
  fps: number
  /** The heights the player found, and the one it plays. */
  qualities: number[] | undefined
  playing: number
  /** The connection's speed, once measured. */
  link: number | null
  /** The AI's speed measured live. */
  live: number | null
  setQuality: (quality: number | undefined) => void
  setFps: (fps: number) => void
  /** Whether Auto is offered. */
  auto: boolean
}) {
  const [peek, setPeek] = useState<{ height?: number; rate?: number } | null>(null)
  const c = choicesOf(options, quality, fps, playingHeights)
  const src = c.source
  const offered = c.rates.filter(r => isDrawn(r, src))
  const plain = [...new Set([src, ...c.rates.filter(r => !isDrawn(r, src))])].sort((a, b) => a - b)
  // Those too heavy at this quality keep their place, so nothing moves when it changes.
  const drawn = [...new Set([...offered, ...(options?.ai === 'ready' ? options.drawable_rates ?? [] : [])])].sort((a, b) => a - b)

  const heights = options?.heights ?? []
  const cells: Cell[] = heights.flatMap((height, h) => [...plain, ...offered].map(rate => {
    const bits = options!.bandwidths[h] ?? 0, ai = isDrawn(rate, src)
    return {
      height, rate, drawn: ai, bps: ai ? bits * Math.sqrt(rate / src) : bits,
      speed: ai ? options!.ai_speeds?.[options!.frame_rates.indexOf(rate)]?.[h] ?? null : null,
    }
  }))
  // On Auto, what the player picked.
  const height = c.quality === 'source' ? c.best
    : c.quality !== 'auto' ? Number(c.quality)
      : heights.length && !heights.includes(playing) ? c.best : playing
  const rate = c.fps || src
  const cellAt = (h: number, r: number) => cells.find(x => x.height === h && x.rate === r) ?? null
  const planned = cellAt(height, rate)
  // What plays draws at the speed measured live, once a piece of it is.
  const live = c.drawn ? drawing : null
  const cur = planned && live !== null ? { ...planned, speed: live } : planned

  const pickHeight = (h: number) => setQuality(h === c.best ? undefined : h)
  const pickRate = (r: number) => setFps(r === src ? 0 : r)

  const trouble = (h: number, r: number) => {
    const cell = cellAt(h, r)
    return cell ? cellTrouble(cell === planned && cur ? cur : cell, link, src) : null
  }
  const qualities: Choice[] = [
    ...(auto ? [{ id: 'auto', text: 'Auto', on: c.quality === 'auto', pick: () => setQuality(0) }] : []),
    ...[...c.lighter].reverse().map(h => ({
      id: String(h), text: `${h}p`, on: c.quality === String(h), trouble: trouble(h, rate), peek: { height: h }, pick: () => pickHeight(h),
    })),
    {
      id: 'source', text: 'Source', sub: c.best ? `${c.best}p` : undefined, name: c.best ? `Source, ${c.best}p` : undefined, on: c.quality === 'source',
      trouble: trouble(c.best, rate), peek: { height: c.best }, pick: () => setQuality(undefined),
    },
  ]
  const rateChoice = (r: number): Choice => {
    const off = isDrawn(r, src) && !offered.includes(r)
    // The source's own, slowed: never "0 fps".
    const shown = Math.max(1, Math.round(r))
    return {
      id: r === src ? 'own' : String(r), text: r ? String(shown) : 'Original', rolls: r === src, name: r ? `${shown} fps` : undefined, on: r === rate, off,
      trouble: off ? `too heavy for the GPU at ${height}p` : trouble(height, r), peek: { rate: r }, pick: () => pickRate(r),
    }
  }

  const would = peek && cellAt(peek.height ?? height, peek.rate ?? rate)
  const seen = would && would !== planned ? would : null

  const preparing = options?.ai === 'preparing'
  return {
    c, src, offered, plain, drawn, cells, height, rate, planned, cur, live,
    pickHeight, pickRate, trouble, qualities, rateChoice, would, seen, peek, setPeek,
    preparing, withAi: drawn.length > 0 || preparing,
  }
}
