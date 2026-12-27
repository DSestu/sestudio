import { TextTrack, type MediaPlayerInstance } from '@vidstack/react'
import type { Phrase } from './api'

/** The track the AI subtitles go in, apart from the video's own. */
export const AI_TRACK = 'ai-subtitles'
/** The one the lines of a dub that is late go in, over the original voices. */
export const LATE_TRACK = 'ai-late'
export const isAi = (track: { id: string } | null | undefined) => track?.id === AI_TRACK || track?.id === LATE_TRACK

type Player = Pick<MediaPlayerInstance, 'textTracks' | 'el'>

/** Add a line to a track, laid out as those of a subtitle file. */
export function addLine(track: TextTrack, { a, b, text }: { a: number; b: number; text: string }): void {
  // Chromium's own cues have no `positionAlign`: the player then gives them the
  // left half of the picture.
  track.addCue(Object.assign(new VTTCue(a, b, text), { positionAlign: 'auto' }))
}

/** Give the browser's own <track>, which an iPhone in full screen shows, the
 *  lines it lacks: vidstack fills it once, and it is emptied as it loads. */
export function fillNative(p: Player, track: TextTrack): void {
  const native = p.el?.querySelector<HTMLTrackElement>(`track[id="${track.id}"]`)?.track
  if (!native) return
  for (const cue of track.cues as unknown as TextTrackCue[]) if (cue.track !== native) native.addCue(cue)
}

/** Shows the lines of a late dub, as subtitles, while no others do. */
export function lateLines(language: string, label: string) {
  let track: TextTrack | null = null
  let off = false
  return (p: Player, speech: Phrase[]): void => {
    const due = new Map(speech.flatMap(({ a, b, text }) => (text ? [[`${a} ${text}`, { a, b, text }]] : [])))
    const others = p.textTracks.toArray().some(t => t !== track && t.mode === 'showing' && /subtitles|captions/.test(t.kind))
    // Turned off in the player's own menu: for as long as this video plays so.
    if (track && track.mode !== 'showing' && !others) off = true
    if (!due.size || others || off) {
      if (track) p.textTracks.remove(track)
      track = null
      return
    }
    if (!track) {
      track = new TextTrack({ id: LATE_TRACK, kind: 'subtitles', language, label })
      p.textTracks.add(track)
      track.setMode('showing')
    }
    // First: vidstack removes a line from there too, which throws if it is not in.
    fillNative(p, track)
    for (const cue of [...track.cues]) if (!due.delete(`${cue.startTime} ${cue.text}`)) track.removeCue(cue)
    for (const line of due.values()) addLine(track, line)
    fillNative(p, track)
  }
}
