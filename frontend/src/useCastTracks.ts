import { useEffect, useState } from 'react'
import { castTracks, type CastTracks } from './api'
import { useCastState } from './cast'
import type { CastPlayback } from './useCastPlayback'

/** The sound and subtitle tracks of what is cast, asked for again with each
 *  video. A Chromecast's captions are its own, switched there; the rest comes
 *  from the server, a TV's captions burnt in by language. */
export function useCastTracks({ target, video, url, asked }: Pick<CastPlayback, 'target' | 'video' | 'url' | 'asked'>) {
  const cast = useCastState()
  const [found, setFound] = useState<{ of: string; tracks: CastTracks } | null>(null)
  useEffect(() => {
    if (!video || !url) return
    let live = true
    void castTracks(asked).then(tracks => { if (live) setFound({ of: url, tracks }) })
    return () => { live = false }
  }, [video, url, asked])
  const tracks = found?.of === url ? found.tracks : null
  const audio = tracks?.audio ?? []
  const langs = [...new Map((tracks?.subtitles ?? []).map(s => [s.lang, s])).values()]
  return {
    audio: audio.map(a => ({ label: a.label, on: a.index === tracks?.audio_now })),
    captions: target === 'chromecast'
      ? cast.textTracks.map(t => ({ label: t.label, on: t.id === cast.activeTextTrackId }))
      : langs.map(s => ({ label: s.label, on: s.lang === tracks?.lang_now })),
    /** What the server and the Chromecast call them. */
    audioId: (i: number) => audio[i].index,
    captionId: (i: number) => cast.textTracks[i].id,
    lang: (i: number) => langs[i].lang,
    /** The TV took these. */
    now: (next: { audio?: number; lang?: string }) => setFound(f => f && {
      ...f, tracks: { ...f.tracks, audio_now: next.audio ?? f.tracks.audio_now, lang_now: next.lang === undefined ? f.tracks.lang_now : next.lang || null },
    }),
  }
}
