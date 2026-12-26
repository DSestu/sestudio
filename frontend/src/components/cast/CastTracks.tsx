import { useEffect, useState } from 'react'
import { castSetTracks, castTracks, mediaPlan, type CastTracks as Tracks, type VoicesState } from '../../api'
import type { VoicesAsk } from '../../aiVoices'
import { castReplaceMedia, castSetTextTrack, useCastState } from '../../cast'
import { dlnaSeek } from '../../dlnaControl'
import { loadPlayerPrefs } from '../../playerPrefs'
import VoicePickers from '../VoicePickers'

/** The sound and the subtitles of what is cast: its own tracks, and what AI
 *  makes of them.
 *
 * A Chromecast's captions are its own, switched on the receiver; its audio,
 * and a DLNA TV's both, come from the server and change in place, as the
 * quality does — or, for a cast still playing the file itself, by moving it to
 * the re-encoded stream once, put back where it was. */
export default function CastTracks({ target, position, voices, disabled, onAsk, onDropFrames }: {
  target: 'dlna' | 'chromecast'
  /** Where the cast plays: a TV restarted for a change resumes there. */
  position: number
  voices: VoicesState | null
  disabled: boolean
  onAsk: (next: Partial<VoicesAsk>) => void
  onDropFrames: () => void
}) {
  const cast = useCastState()
  const url = target === 'chromecast' ? cast.mediaUrl : undefined
  const known = target === 'dlna' || Boolean(cast.mediaUrl)
  const [tracks, setTracks] = useState<Tracks | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!known) return
    let live = true
    void castTracks(url).then(found => { if (live) setTracks(found) })
    return () => { live = false }
  }, [known, url])

  async function change(next: { audio?: number; lang?: string }) {
    const id = target === 'dlna' ? 'dlna' : cast.liveId
    const at = position
    setBusy(true)
    try {
      setTracks(t => t && {
        ...t,
        audio_now: next.audio ?? t.audio_now,
        lang_now: next.lang === undefined ? t.lang_now : next.lang || null,
      })
      if (target === 'chromecast' && !cast.liveId) {
        const { tvQuality: quality = 0, tvFps: fps = 0 } = loadPlayerPrefs()
        await castReplaceMedia(await mediaPlan({
          url: cast.mediaUrl, screen: 'chromecast', quality, fps, audio: next.audio,
        }), quality)
      } else if (await castSetTracks(id, next)) {
        await new Promise(r => setTimeout(r, 1500)) // let the renderer load
        await dlnaSeek(at)
      }
    } catch {
      // the dropdown keeps the pick; the cast plays on as it was
    } finally {
      setBusy(false)
    }
  }

  const audio = tracks?.audio ?? []
  // One entry a language: a TV's captions are burnt in by language.
  const langs = [...new Map((tracks?.subtitles ?? []).map(s => [s.lang, s])).values()]
  const captions = target === 'chromecast'
    ? cast.textTracks.map(t => ({ label: t.label, on: t.id === cast.activeTextTrackId }))
    : langs.map(s => ({ label: s.label, on: s.lang === tracks?.lang_now }))

  return (
    // On a phone, label over control and two to a row, as in Send to TV.
    <div className="flex items-center gap-3 flex-wrap empty:hidden max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:[&>label]:flex-col max-md:[&>label]:items-start max-md:[&>label]:gap-1 max-md:[&_select]:w-full max-md:[&>div]:col-span-2">
      <VoicePickers
        ask={voices?.asked ?? ''}
        state={voices}
        position={position}
        audio={audio.map(a => ({ label: a.label, on: a.index === tracks?.audio_now }))}
        captions={captions}
        disabled={busy || disabled}
        row={{
          line: 'flex items-center gap-2 text-sm [&>span:first-child]:text-base-content/60',
          control: 'select select-sm select-bordered',
        }}
        onAsk={next => {
          // Those are in the picture: its own on top would be read twice.
          if (next.subs && target === 'chromecast') castSetTextTrack(null)
          onAsk(next)
        }}
        onAudio={i => void change({ audio: audio[i].index })}
        onCaption={i => {
          if (target === 'chromecast') castSetTextTrack(i === null ? null : cast.textTracks[i].id)
          else void change({ lang: i === null ? '' : langs[i].lang })
        }}
        onDropFrames={onDropFrames}
      />
    </div>
  )
}
