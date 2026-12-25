import { describe, expect, it } from 'vitest'
import { libraryAudioUrl, toMusicTrack } from './musicLibraries'
import { addPayload } from './musicQueue'

describe('tracks of other libraries', () => {
  const server = (id: string, library: string, crate: string, folder: string) => ({
    id, library, crate, library_label: 'NAS', source: 'file', title: id, artist: '', album: '', duration: 60, folder, name: folder,
  })

  it('keep a missing artist unknown', () => {
    expect(toMusicTrack(server('a', 'f1', 'f1', 'X')).artist).toBe('Unknown artist')
  })

  it('play from their own library route', () => {
    expect(libraryAudioUrl({ library: 'r1', id: 'r1-abc' })).toBe('/api/music/libraries/r1/tracks/r1-abc/audio')
  })

  it('queue as a streamed item when they are online likes, else as a bare reference', () => {
    const like = toMusicTrack({ ...server('yt:x', 'online', 'y1', 'y1'), source: 'ytmusic', title: 'Song' })
    const file = toMusicTrack(server('a', 'f1', 'f1', 'X'))
    expect(addPayload([like, file], 'append').tracks).toEqual([
      { library: 'online', track_id: 'yt:x', source: 'ytmusic', title: 'Song', artist: 'Unknown artist', duration: 60 },
      { library: 'f1', track_id: 'a' },
    ])
  })
})
