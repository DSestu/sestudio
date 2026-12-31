import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SeasonDetail } from './api'

vi.mock('./api', () => ({ getSeason: vi.fn(), DOWNLOADED_SOURCE: 'downloaded', FOLDER_SOURCE: 'folder' }))
vi.mock('./downloadedLibrary', () => ({
  downloadedSnapshot: vi.fn(() => []),
  refreshDownloadedLibrary: vi.fn(() => Promise.resolve()),
}))
vi.mock('./folderOrder', () => ({ folderSeason: vi.fn() }))
import type { DownloadedTitle } from './api'
import { getSeason } from './api'
import { downloadedSnapshot, refreshDownloadedLibrary } from './downloadedLibrary'
import { clearSeasonCache, getSeasonCached, seasonOnDisk } from './seasonCache'

const detail = { episodes: [] } as unknown as SeasonDetail

describe('getSeasonCached', () => {
  beforeEach(() => {
    clearSeasonCache()
    vi.mocked(getSeason).mockReset()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('answers the same page from one request', async () => {
    vi.mocked(getSeason).mockResolvedValue(detail)
    const a = getSeasonCached('u', 'vf', 's')
    const b = getSeasonCached('u', 'vf', 's')
    expect(a).toBe(b)
    expect(getSeason).toHaveBeenCalledTimes(1)
    await a
  })

  it('keys on language and source too', async () => {
    vi.mocked(getSeason).mockResolvedValue(detail)
    await getSeasonCached('u', 'vf', 's')
    await getSeasonCached('u', 'vostfr', 's')
    await getSeasonCached('u', 'vf', 'other')
    expect(getSeason).toHaveBeenCalledTimes(3)
  })

  it('forgets a failure so the next ask retries', async () => {
    vi.mocked(getSeason).mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(detail)
    await expect(getSeasonCached('u', 'vf', 's')).rejects.toThrow('down')
    await Promise.resolve()
    await expect(getSeasonCached('u', 'vf', 's')).resolves.toBe(detail)
    expect(getSeason).toHaveBeenCalledTimes(2)
  })

  it('expires after five minutes', async () => {
    vi.mocked(getSeason).mockResolvedValue(detail)
    await getSeasonCached('u', 'vf', 's')
    vi.advanceTimersByTime(5 * 60 * 1000 + 1)
    await getSeasonCached('u', 'vf', 's')
    expect(getSeason).toHaveBeenCalledTimes(2)
  })
})

describe('a title held only on disk', () => {
  const file = (number: number, lang: string, title = `Ep ${number}`) =>
    ({ path: `My Show/Season 01/${lang}/S01E0${number}.mp4`, number, title, lang, size: 1, mtime: 0 })
  const show = {
    key: 'My Show|S1', folder: 'My Show', series: 'My Show', season: 1, is_film: false,
    poster_url: '', page_url: '', source: '', langs: ['vf', 'vostfr'], size: 3, mtime: 0,
    files: [file(1, 'vf', 'Pilot'), file(1, 'vostfr'), file(2, 'vf')],
  } as DownloadedTitle

  beforeEach(() => {
    vi.mocked(getSeason).mockReset()
    vi.mocked(refreshDownloadedLibrary).mockClear()
  })

  it('is built from the listing, with no request', async () => {
    vi.mocked(downloadedSnapshot).mockReturnValue([show])
    const detail = await getSeasonCached('downloaded:My Show|1', 'vf', 'downloaded')
    expect(getSeason).not.toHaveBeenCalled()
    expect(refreshDownloadedLibrary).not.toHaveBeenCalled()
    expect(detail.source).toBe('downloaded')
    expect(detail.available_langs).toEqual(['vf', 'vostfr'])
    expect(detail.episodes.map(e => [e.number, e.title, e.langs, e.embed_urls]))
      .toEqual([[1, 'Pilot', ['vf', 'vostfr'], {}], [2, 'Ep 2', ['vf'], {}]])
  })

  it('reads the listing again, then asks the server, when it is not listed', async () => {
    vi.mocked(downloadedSnapshot).mockReturnValue([])
    const gone = new Error('That title is no longer on disk.')
    vi.mocked(getSeason).mockRejectedValue(gone)
    await expect(getSeasonCached('downloaded:Nope|1', 'vf', 'downloaded')).rejects.toBe(gone)
    expect(refreshDownloadedLibrary).toHaveBeenCalledTimes(1)
    expect(getSeason).toHaveBeenCalledWith('downloaded:Nope|1', 'vf', 'downloaded')
  })

  it('stands in for a site page that is gone, found by its address', async () => {
    const saved = { ...show, page_url: 'https://site/1-my-show.html' }
    vi.mocked(downloadedSnapshot).mockReturnValue([show, saved])
    const found = await seasonOnDisk(['https://other/2.html', saved.page_url])
    expect(found?.url).toBe(saved.page_url)
    expect(found?.detail.episodes.map(e => e.number)).toEqual([1, 2])
  })

  it('is nothing for a page none of whose files was saved', async () => {
    vi.mocked(downloadedSnapshot).mockReturnValue([show])
    expect(await seasonOnDisk(['', 'https://site/3.html'])).toBeNull()
    expect(refreshDownloadedLibrary).toHaveBeenCalledTimes(1)
  })
})
