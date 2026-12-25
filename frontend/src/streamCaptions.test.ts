import { TextTrack, TextTrackList } from '@vidstack/react'
import { expect, it } from 'vitest'
import { dropStreamCaptions } from './streamCaptions'

const track = (id: string, label: string) =>
  new TextTrack({ id, label, language: 'fr', kind: 'subtitles', default: true })

it("drops the last source's captions, and the next one's can be the default", () => {
  const tracks = new TextTrackList()
  tracks.add(track('hls-subtitles-0', 'old'))
  tracks.add(track('beside', 'a file of its own'))

  dropStreamCaptions(tracks)
  const next = track('hls-subtitles-0', 'new')
  tracks.add(next)

  expect(tracks.toArray().map(t => t.label)).toEqual(['a file of its own', 'new'])
  // vidstack takes the mark off a track when it still holds another default.
  expect(next.default).toBe(true)
})
