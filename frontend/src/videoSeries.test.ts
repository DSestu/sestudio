import { describe, expect, it } from 'vitest'
import type { GameGroup, VideoInfo } from './api'
import { endsOnName, seriesOf, seriesPart, videoId } from './videoSeries'

const v = (title: string) => ({ title, page_url: title } as VideoInfo)
const none = { list: null, others: [], games: [] }

describe('seriesPart', () => {
  it('reads the part number, the name and keys the rest of the title', () => {
    const a = seriesPart('VOD - Laink et Terracid // GTA VI [6/10]')
    const b = seriesPart('VOD - Laink et Terracid // GTA VI [7/10]')
    expect(a?.n).toBe(6)
    expect(a?.key).toBe(b?.key)
    expect(a?.name).toBe('VOD - Laink et Terracid // GTA VI')
    expect(seriesPart('QUADRILLION CARROTS #1')?.n).toBe(1)
    expect(seriesPart('Zelda Partie 12')?.n).toBe(12)
    expect(seriesPart('Élan (Partie 2)')?.name).toBe('Élan')
    expect(seriesPart('Elden Ring Ep. 3 : le boss')?.n).toBe(3)
    expect(seriesPart('Shred a Billion')).toBeNull()
  })
})

describe('videoId', () => {
  it('is the same for every address of a video', () => {
    expect(videoId('https://youtu.be/abcdefghijk?t=3')).toBe('abcdefghijk')
    expect(videoId('https://www.youtube.com/watch?v=abcdefghijk')).toBe('abcdefghijk')
    expect(videoId('https://www.twitch.tv/videos/42')).toBe('https://www.twitch.tv/videos/42')
  })
})

describe('seriesOf', () => {
  const games = [{ name: 'Minecraft', videos: [
    { ...v('d (Minecraft)'), game: 'Minecraft' },
    { ...v('c (Minecraft Hardcore)'), game: 'Minecraft Hardcore' },
    { ...v('b (Minecraft)'), game: 'Minecraft' },
    { ...v('a (Minecraft)'), game: 'Minecraft' },
  ] }] as GameGroup[]

  it('puts the numbered parts it finds in order', () => {
    const others = ['GTA VI [7/10]', 'Rayman', 'GTA VI [4/10]', 'GTA 5 [5/10]'].map(v)
    const series = seriesOf(v('GTA VI [6/10]'), { ...none, others })
    expect(series?.videos.map(e => e.title)).toEqual(['GTA VI [4/10]', 'GTA VI [6/10]', 'GTA VI [7/10]'])
    expect(series?.at).toBe(1)
    expect(seriesOf(v('GTA VI [6/10]'), none)).toBeNull()
  })

  it('follows the videos about the very same game, oldest first', () => {
    const series = seriesOf(v('b (Minecraft)'), { ...none, games })
    expect(series).toMatchObject({ name: 'Minecraft', at: 1 })
    expect(series?.videos.map(e => e.title)).toEqual(['a (Minecraft)', 'b (Minecraft)', 'd (Minecraft)'])
    expect(seriesOf(v('c (Minecraft Hardcore)'), { ...none, games })).toBeNull()
  })

  it('keeps to the playlist a video was opened from', () => {
    const list = { name: 'REACT', videos: [v('z'), v('b (Minecraft)')] }
    expect(seriesOf(v('b (Minecraft)'), { ...none, list, games })).toMatchObject({ name: 'REACT', at: 1 })
    expect(seriesOf(v('a (Minecraft)'), { ...none, list, games })?.name).toBe('Minecraft')
  })
})

it('endsOnName asks for games only when a title may name one', () => {
  expect(endsOnName('IL EST FURIEUX (CS2) ft. Squeezie')).toBe(true)
  expect(endsOnName('SANS RIEN')).toBe(false)
})
