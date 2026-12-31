import { useEffect, useState } from 'react'
import type { StreamSource, StreamSubtitle } from './api'

const NONE: StreamSubtitle[] = []
// By address, which is new each time a source is resolved.
const late = new Map<string, Promise<StreamSubtitle[]>>()

/** A source's subtitles, asked for once when it came without them: their host
 *  can take 15 s to answer, which the video does not wait for. */
export function subtitlesOf(source: Pick<StreamSource, 'subtitles' | 'subtitles_url'>): Promise<StreamSubtitle[]> {
  if (!source.subtitles_url) return Promise.resolve(source.subtitles ?? NONE)
  let list = late.get(source.subtitles_url)
  if (!list) {
    list = fetch(source.subtitles_url).then(r => (r.ok ? r.json() : NONE)).catch(() => NONE)
    late.set(source.subtitles_url, list)
  }
  return list
}

/** The subtitles *source* has so far. */
export function useSubtitles(source: StreamSource | null): StreamSubtitle[] {
  const [found, setFound] = useState<{ source: StreamSource; list: StreamSubtitle[] } | null>(null)
  useEffect(() => {
    if (!source?.subtitles_url) return
    let live = true
    void subtitlesOf(source).then(list => { if (live) setFound({ source, list }) })
    return () => { live = false }
  }, [source])
  return found && found.source === source ? found.list : source?.subtitles ?? NONE
}
