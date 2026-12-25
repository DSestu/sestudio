import type { TextTrackList } from '@vidstack/react'

/** Remove the captions the last source's own playlist listed: vidstack keeps
 *  them, so the next source's showed on top of them, each line twice. */
export function dropStreamCaptions(tracks: TextTrackList | undefined): void {
  for (const track of tracks?.toArray() ?? []) {
    if (!track.id.startsWith('hls-')) continue
    // vidstack files its default under "captions" but forgets it by the track's
    // own kind: left as "subtitles", it would stay the default once removed.
    Object.assign(track, { kind: 'captions' })
    tracks?.remove(track)
  }
}
