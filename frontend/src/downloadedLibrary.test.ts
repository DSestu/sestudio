import { describe, expect, it } from 'vitest'
import type { DownloadedFile, DownloadedTitle, EpisodeDetail } from './api'
import { fileFor, langsFor, renumbered } from './downloadedLibrary'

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
