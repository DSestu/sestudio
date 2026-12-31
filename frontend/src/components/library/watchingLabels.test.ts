import { describe, expect, it } from 'vitest'
import type { DownloadedFile, DownloadedTitle } from '../../api'
import type { WatchingItem } from '../../watchState'
import { askedAs, episodeLabel, fileToPlay, watchingContext } from './watchingLabels'

function item(over: Partial<WatchingItem> = {}): WatchingItem {
  return {
    series: 'Bleach',
    season: 1,
    poster_url: 'p.jpg',
    page_url: 'u',
    lang: 'vf',
    resume: { number: 4, title: 'The Cursed Sword', position: 500, duration: 1000 },
    isNextUp: false,
    watchedCount: 3,
    updatedAt: 1000,
    ...over,
  }
}

describe('episodeLabel', () => {
  it('zero-pads season and episode', () => {
    expect(episodeLabel(1, 4)).toBe('S01E04')
    expect(episodeLabel(12, 130)).toBe('S12E130')
  })
})

describe('watchingContext', () => {
  it('names the episode being resumed', () => {
    expect(watchingContext(item())).toBe('S01E04 · The Cursed Sword')
  })

  it('marks a fresh episode as up next, without a title it does not know', () => {
    const next = item({ isNextUp: true, resume: { number: 5, title: '', position: 0, duration: 0 } })
    expect(watchingContext(next)).toBe('Up next · S01E05')
  })

  it('omits the episode label for a film', () => {
    const film = item({ season: 0, resume: { number: 0, title: 'Dune', position: 10, duration: 100 } })
    expect(watchingContext(film)).toBe('Dune')
  })

  it('falls back to "Film" when a film has no title', () => {
    const film = item({ season: 0, resume: { number: 0, title: '', position: 10, duration: 100 } })
    expect(watchingContext(film)).toBe('Film')
  })

  it('drops the separator when an episode title is missing', () => {
    expect(watchingContext(item({ resume: { number: 4, title: '', position: 1, duration: 2 } })))
      .toBe('S01E04')
  })
})

describe('fileToPlay', () => {
  const file = (number: number): DownloadedFile => ({ path: `Bleach/E0${number}.mkv`, number, title: '', lang: 'vf', size: 1, mtime: 0 })
  const files: DownloadedTitle[] = [{
    key: 'Bleach|S1', folder: 'Bleach', series: 'Bleach', season: 1, is_film: false,
    poster_url: '', page_url: '', source: '', langs: ['vf'], files: [file(4), file(5)], size: 2, mtime: 0,
  }]

  it('is the episode on this PC, whichever site it was watched on', () => {
    expect(fileToPlay(item({ source: 'fstream' }), files)).toBe('Bleach/E04.mkv')
    expect(fileToPlay(item({ resume: { number: 6, title: '', position: 0, duration: 0 } }), files)).toBeUndefined()
  })

  it('is the very file a folder was left in, not the one with its number', () => {
    expect(fileToPlay(item({ source: 'folder', file_key: 'file|nas|Films/a.mkv' }), files)).toBe('nas:Films/a.mkv')
    expect(fileToPlay(item({ source: 'folder', file_key: 'file|local|Films/a.mkv' }), files)).toBe('Films/a.mkv')
  })

  it('is unknown for the next file of a folder, for a web page and for audio', () => {
    expect(fileToPlay(item({ source: 'folder', after_key: 'file|local|Films/a.mkv' }), files)).toBeUndefined()
    expect(fileToPlay(item({ source: 'web', file_key: 'link|https://example.com/a' }), files)).toBeUndefined()
    expect(fileToPlay(item({ source: 'listen', file_key: 'file|local|Sound/a.mp3' }), files)).toBeUndefined()
  })
})

describe('askedAs', () => {
  const known: DownloadedTitle = {
    key: 'k', folder: 'Erased/VOSTFR', series: 'VOSTFR', name: 'Erased', season: 1, is_film: false,
    poster_url: '', page_url: '', source: '', langs: [], size: 1, mtime: 0,
    meta: { id: 1, kind: 'tv', title: 'ERASED', original: '', year: 2016, poster: '', rating: 8.5, genres: [] },
    files: [{ path: 'nas:Erased/VOSTFR/1.mkv', number: 1, title: '', lang: '', size: 1, mtime: 0 }],
  }
  const folder = item({ series: 'VOSTFR', source: 'folder', file_key: 'file|nas|Erased/VOSTFR/1.mkv' })

  it('is what Media says the files of a folder are, for the next one too', () => {
    expect(askedAs(folder, [known])).toEqual({ name: 'ERASED', isFilm: false, year: 2016 })
    expect(askedAs({ ...folder, file_key: undefined, after_key: folder.file_key }, [known]).name).toBe('ERASED')
  })

  it('is what Media says a title opened from it is', () => {
    expect(askedAs({ series: 'VOSTFR', season: 1, source: 'downloaded' }, [known]).name).toBe('ERASED')
    expect(askedAs({ series: 'VOSTFR', season: 1, source: 'fstream' }, [known]).name).toBe('VOSTFR')
  })

  it('is its own name when Media does not know it, or keeps it private', () => {
    expect(askedAs(folder, []).name).toBe('VOSTFR')
    expect(askedAs(folder, [{ ...known, private: true }]).name).toBe('VOSTFR')
    expect(askedAs(item(), [known]).name).toBe('Bleach')
  })
})
