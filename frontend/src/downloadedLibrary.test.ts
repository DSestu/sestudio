import { describe, expect, it } from 'vitest'
import type { DownloadedFile, DownloadedTitle, EpisodeDetail } from './api'
import { fileFor, langsFor, originalFor, renamedIn, renumbered, versionName, versionOf, versionParam, versionsOf, videosOf } from './downloadedLibrary'

const file = (number: number, lang: string): DownloadedFile =>
  ({ path: `S01E0${number}.${lang}.mkv`, number, title: '', lang, size: 1, mtime: 0 })

const title = (files: DownloadedFile[]): DownloadedTitle => ({
  key: 'Britannia|S1', folder: 'Britannia', series: 'Britannia', season: 1, is_film: false,
  poster_url: '', page_url: '', source: '', langs: [], files, size: 1, mtime: 0,
})

describe('a file stored without a language', () => {
  const all = [title([file(1, 'other'), file(2, 'vostfr'), file(2, 'other')])]

  it('plays in whatever language a site calls it', () => {
    expect(fileFor(all, 'Britannia', 1, 1, 'vf')?.path).toBe('S01E01.other.mkv')
  })

  it('loses to a file stored in the language asked for', () => {
    expect(fileFor(all, 'Britannia', 1, 2, 'vostfr')?.path).toBe('S01E02.vostfr.mkv')
  })

  it('counts as the language on screen', () => {
    expect(langsFor(all[0], 1, 'vf')).toEqual(['other', 'vf'])
    expect(langsFor(all[0], 1)).toEqual(['other'])
  })
})

describe('renumbered', () => {
  it("follows a page's videos as the page gains new ones", () => {
    const saved = { ...title([{ ...file(1, 'vo'), path: 'Web/Page/Saison 1/VO/S01E01 - Old one.mkv' }]), series: 'Page', season: 1, is_film: false }
    const listed = [
      { number: 1, filename: 'S01E01 - New one.mp4' },
      { number: 2, filename: 'S01E02 - Old one.mp4' },
    ] as EpisodeDetail[]
    const now = renumbered([saved], 'Page', 1, listed)
    expect(fileFor(now, 'Page', 1, 1, 'vo')).toBeUndefined()
    expect(fileFor(now, 'Page', 1, 2, 'vo')?.path).toContain('Old one')
  })
})

describe('the versions of a file', () => {
  const file = (path: string, more: object = {}) => ({ path, number: 1, title: '', lang: 'vf', size: 1, mtime: 0, ai_fps: 0, height: 0, ...more })
  // As the server lists them: the one to play first.
  const files = [
    file('Show/VF/S01E01 - One (60 fps AI).mp4', { ai_fps: 60 }), file('Show/VF/S01E01 - One.mkv'),
    file('Show/VF/S01E01 - One (720p).mp4', { height: 720 }), file('Other/VF/S01E01 - One.mkv'),
    file('Show/VF/S01E02 - Two (2004).mkv', { number: 2 }),
  ]
  const all = [{ series: 'Show', season: 1, is_film: false, files }] as unknown as Parameters<typeof fileFor>[0]

  it('are those beside it made from the same video', () => {
    expect(versionsOf(all[0], files[1])).toHaveLength(3)
  })
  it('play in the order listed until one is picked, then that one', () => {
    expect(fileFor(all, 'Show', 1, 1, 'vf')).toBe(files[0])
    expect(fileFor(all, 'Show', 1, 1, 'vf', files[1])).toBe(files[1])
  })
  it('leave an episode without the picked one to its own file', () => {
    expect(fileFor(all, 'Show', 1, 2, 'vf', files[0])).toBe(files[4])
  })
})

describe('a slowed copy', () => {
  const file = (path: string, more: object = {}) => ({ path, number: 1, title: '', lang: 'vf', size: 1, mtime: 0, ai_fps: 0, height: 0, speed: 1, ...more })
  const slow = file('Show/VF/S01E01 - One (60 fps AI, 0.25x).mp4', { ai_fps: 60, speed: 0.25 })
  const own = file('Show/VF/S01E01 - One.mkv')
  const show = (...files: object[]) => [{ series: 'Show', season: 1, is_film: false, files }] as unknown as Parameters<typeof fileFor>[0]

  it('only plays when it is picked, by its link too', () => {
    const both = show(slow, own)
    expect(fileFor(both, 'Show', 1, 1, 'vf')).toBe(own)
    const link = versionParam(both[0], slow as DownloadedFile)
    expect(link).toBe('60x0x0.25')
    expect(fileFor(both, 'Show', 1, 1, 'vf', versionOf(link))).toBe(slow)
    expect(versionName(slow as DownloadedFile)).toBe('60 fps, 0.25×')
  })
  it('alone, does not stand for the video', () => {
    const alone = show(slow)
    expect(fileFor(alone, 'Show', 1, 1, 'vf')).toBeUndefined()
    expect(fileFor(alone, 'Show', 1, 1, 'vf', { ai_fps: 60, speed: 0.25 })).toBe(slow)
    expect(originalFor(alone, 'Show', 1, 1, 'vf')).toBeUndefined()
    expect(langsFor(alone[0], 1)).toEqual([])
  })
})

describe('a title holding versions', () => {
  const f = (path: string, more: object = {}) => ({ path, number: 1, title: 'One', lang: 'vf', size: 1, mtime: 0, ...more })
  const files = [f('S/One (60 fps AI, 720p).mp4', { ai_fps: 60, height: 720 }), f('S/One.mkv'), f('S/Two (2004).mkv', { number: 2 })]
  const title = { files } as unknown as Parameters<typeof videosOf>[0]

  it('counts each video once, as the version that plays', () => {
    expect(videosOf(title)).toEqual([files[0], files[2]])
  })
  it('opens at the file picked, not at the one that plays by default', () => {
    expect(versionOf(versionParam(title, files[1] as DownloadedFile))).toEqual({ ai_fps: 0, height: 0 })
    expect(versionName(files[0] as DownloadedFile)).toBe('60 fps, 720p')
    expect(versionParam({ ...title, files: [files[2]] } as typeof title, files[2] as DownloadedFile)).toBeUndefined()
  })
})

it('says which episodes were listed under another key', () => {
  const all = [title([{ ...file(1, 'vf'), was: 'Britannia - 01 - Name|S0|E0' }, file(9, 'vf')])]
  expect(renamedIn(all)).toEqual([{
    was: 'Britannia - 01 - Name|S0|E0',
    key: 'Britannia|S1|E1',
    now: { series: 'Britannia', season: 1, number: 1, page_url: expect.stringContaining('Britannia'), seasonEpisodes: 9 },
  }])
})
