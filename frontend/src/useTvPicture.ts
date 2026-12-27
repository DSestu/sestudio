import { useEffect, useRef, useState } from 'react'
import { downloadedFrames, mediaFrame } from './api'
import { mediaKey } from './browsePath'
import { nearestFrame, pictureOf, type TvImage } from './castState'
import type { PlayableEpisode } from './providers'
import { useSeasonStills } from './useSeasonStills'
import { useTmdb } from './useTmdb'

/** How long before a frame still being made is asked for again. */
const AGAIN_MS = 3000

/** What the TV drawn on the page shows of the video at *url*: the nearest of
 *  its ten frames, else its still or its poster. */
export function useTvPicture({ url, position, duration, ep, locked }: {
  url: string
  position: number
  duration: number
  ep: PlayableEpisode | undefined
  /** Private, and nobody may see it here. */
  locked: boolean
}): TvImage | 'lock' | null {
  const parsed = url && !locked ? new URL(url, 'http://here') : null
  const path = parsed?.pathname.startsWith('/api/downloaded/') ? parsed.searchParams.get('path') : null
  const file = path ? mediaKey(parsed!.searchParams.get('storage') ?? 'local', path) : ''
  // A live stream has no length, and no frames.
  const online = parsed?.pathname.startsWith('/api/stream/') && duration > 0 ? url : ''
  const n = nearestFrame(position, duration)

  // All that came, until another video: *of* names it.
  const [came, setCame] = useState<{ of: string; frames: Record<number, string> }>({ of: '', frames: {} })
  const at = useRef(position)
  useEffect(() => { at.current = position })

  useEffect(() => {
    if (!file) return
    const stop = new AbortController()
    let src = ''
    downloadedFrames(file, stop.signal).then(strip => {
      if (!strip || stop.signal.aborted) return
      src = URL.createObjectURL(strip)
      setCame({ of: file, frames: { 0: src } })
    }, () => { /* the still stays */ })
    return () => { stop.abort(); URL.revokeObjectURL(src) }
  }, [file])

  const made = useRef<Record<number, string>>({})
  useEffect(() => () => {
    Object.values(made.current).forEach(src => URL.revokeObjectURL(src))
    made.current = {}
  }, [online])
  useEffect(() => {
    if (!online || made.current[n]) return
    const stop = new AbortController()
    let timer = 0
    const ask = async () => {
      const got = document.hidden ? 'wait' : await mediaFrame(online, n, at.current, stop.signal).catch(() => null)
      if (stop.signal.aborted || !got) return
      if (got === 'wait') { timer = window.setTimeout(ask, AGAIN_MS); return }
      made.current[n] = URL.createObjectURL(got)
      setCame({ of: online, frames: { ...made.current } })
    }
    void ask()
    return () => { stop.abort(); window.clearTimeout(timer) }
  }, [online, n])

  const film = ep?.season === 0
  const meta = useTmdb(ep?.series_name ?? null, 0, film, !!ep && !ep.private && !locked)
  const stills = useSeasonStills(film ? undefined : meta?.tmdb_id, ep ? [ep.season] : [])

  const frames = came.of === (file || online) ? came.frames : {}
  // Until the next frame is there, the nearest that is.
  const near = Object.keys(frames).map(Number).sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0]
  return pictureOf({
    locked,
    frame: near === undefined ? null : { src: frames[near], at: file ? n : null },
    still: ep && (film ? meta?.backdrop_url : stills(ep.season, ep.number)),
    poster: ep?.poster_url || meta?.poster_url,
  })
}
