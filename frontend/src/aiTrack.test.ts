import { TextTrack, TextTrackList } from '@vidstack/react'
import { expect, it, vi } from 'vitest'
import { addLine, LATE_TRACK, lateLines } from './aiTrack'

// Chromium's: no `positionAlign`.
class Cue {
  startTime: number
  endTime: number
  text: string
  constructor(a: number, b: number, text: string) { this.startTime = a; this.endTime = b; this.text = text }
}
vi.stubGlobal('VTTCue', Cue)
vi.stubGlobal('TextTrackCue', Cue)

const own = () => new TextTrack({ id: 'own', label: 'French', language: 'fr', kind: 'subtitles' })
const phrase = (a: number, text?: string) => ({ a, b: a + 1, dub: false, sub: false, late: !!text, text })
const player = () => ({ textTracks: new TextTrackList(), el: null })
const shown = (p: ReturnType<typeof player>) => {
  const track = p.textTracks.getById(LATE_TRACK) as TextTrack | null
  return track && track.mode === 'showing' ? track.cues.map(c => c.text) : null
}

it('lays an AI line out as a subtitle file does, in the middle', () => {
  const track = own()
  addLine(track, { a: 1, b: 2, text: 'Hello' })
  expect(track.cues[0]).toMatchObject({ startTime: 1, endTime: 2, text: 'Hello', positionAlign: 'auto' })
})

it('shows the lines of a late dub until it is heard', () => {
  const p = player()
  const show = lateLines('fr', 'French')
  show(p, [phrase(1)])
  expect(shown(p)).toBeNull()
  show(p, [phrase(1, 'one'), phrase(3, 'two')])
  show(p, [phrase(3, 'two'), phrase(5, 'three')])
  expect(shown(p)).toEqual(['two', 'three'])
  show(p, [phrase(3), phrase(5)])
  expect(p.textTracks.length).toBe(0)
})

it('leaves the subtitles that show already alone', () => {
  const p = player()
  const track = own()
  p.textTracks.add(track)
  track.setMode('showing')
  const show = lateLines('fr', 'French')
  show(p, [phrase(1, 'one')])
  expect(shown(p)).toBeNull()
  expect(track.mode).toBe('showing')
  // Picked while the late lines show, it takes their place.
  track.setMode('disabled')
  show(p, [phrase(1, 'one')])
  expect(shown(p)).toEqual(['one'])
  track.setMode('showing')
  show(p, [phrase(1, 'one')])
  expect(p.textTracks.toArray()).toEqual([track])
})

it('stays off once turned off', () => {
  const p = player()
  const show = lateLines('fr', 'French')
  show(p, [phrase(1, 'one')])
  p.textTracks.getById(LATE_TRACK)!.setMode('disabled')
  show(p, [phrase(1, 'one')])
  show(p, [phrase(1, 'one')])
  expect(shown(p)).toBeNull()
})
