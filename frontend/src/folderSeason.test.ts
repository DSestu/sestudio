import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type EpisodeDetail, FOLDER_SOURCE, WEB_SOURCE, folderPageUrl, getSeason, parseFolderUrl } from './api'
import { folderOf } from './browsePath'
import type { PlayableEpisode } from './providers'
import { episodeKey, fileKey, fileProgress, getProgress, ownKey, saveProgress, watchKey } from './watchState'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const folderEp = (path: string, number: number, storage = 'nas'): PlayableEpisode => ({
  series_name: 'South Park', season: 1, number, title: path, page_url: folderPageUrl(storage, 'Séries/SP'),
  lang: 'vf', embed_urls: {}, poster_url: '', source: FOLDER_SOURCE, file_key: fileKey(storage, path),
})

describe('folder seasons', () => {
  it('stands in for a folder with a page URL that reads back', () => {
    expect(folderPageUrl('nas', 'Séries/SP')).toBe('folder:nas|Séries/SP')
    expect(parseFolderUrl('folder:nas|Séries/SP')).toEqual({ storage: 'nas', path: 'Séries/SP' })
    expect(parseFolderUrl('folder:nas|a|b')).toEqual({ storage: 'nas', path: 'a|b' })
    expect(parseFolderUrl(folderPageUrl('local', ''))).toEqual({ storage: 'local', path: '' })
  })

  it('carries the order picked in Media, beside a path that may hold anything', () => {
    const added = { by: 'added', flip: true } as const
    expect(folderPageUrl('nas', 'a,-size|b', added)).toBe('folder:nas,-added|a,-size|b')
    expect(parseFolderUrl('folder:nas,-added|a,-size|b')).toEqual({ storage: 'nas', path: 'a,-size|b', order: added })
    expect(parseFolderUrl('folder:nas,nonsense|a')).toEqual({ storage: 'nas', path: 'a' })
  })

  it('getSeason lists the folder through the folder-season route, keeping it a folder', async () => {
    const body = { season: 1, is_film: false, source: 'downloaded', episodes: [{ number: 1, path: 'a/e1.mkv', storage: 'nas' }] }
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }))
    vi.stubGlobal('fetch', f)
    expect(await getSeason(folderPageUrl('nas', 'a b'), 'vf', FOLDER_SOURCE)).toEqual({ ...body, source: FOLDER_SOURCE })
    expect(f.mock.calls[0][0]).toBe('/api/downloaded/folder-season?storage=nas&path=a+b')
  })

  it('getSeason says why a folder cannot open', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })))
    await expect(getSeason('folder:nas|a', 'vf', FOLDER_SOURCE)).rejects.toThrow('no video')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 409 })))
    await expect(getSeason('folder:nas|a', 'vf', FOLDER_SOURCE)).rejects.toThrow('offline')
  })

  it('keys progress by file, so another file in the folder moves nothing', () => {
    saveProgress(folderEp('a/e2.mkv', 2), 120, 1000)
    expect(episodeKey(folderEp('a/e2.mkv', 2))).toBe('file|nas|a/e2.mkv')
    // A new file sorts first: e2 becomes episode 3, its progress stays put.
    expect(getProgress(folderEp('a/e2.mkv', 3))?.position).toBe(120)
    expect(getProgress(folderEp('a/e1.mkv', 2))).toBeUndefined()
    expect(fileProgress('nas', 'a/e2.mkv')?.position).toBe(120)
    expect(fileProgress('local', 'a/e2.mkv')).toBeUndefined()
  })

  it('keeps the series/season/number key for an ordinary episode', () => {
    const plain: PlayableEpisode = { ...folderEp('x', 4), file_key: undefined }
    expect(episodeKey(plain)).toBe(watchKey('South Park', 1, 4))
  })

  it('finds the folder of a file', () => {
    expect(folderOf('Séries/SP/e1.mkv')).toBe('Séries/SP')
    expect(folderOf('e1.mkv')).toBe('')
  })
})

describe('ownKey', () => {
  const video = { number: 3, embed_urls: { web: 'https://a.org/page#video=x.mp4' } } as unknown as EpisodeDetail
  it("keeps a web page's video by its address, and other episodes by their number", () => {
    expect(ownKey(video, WEB_SOURCE, false)).toBe('link|https://a.org/page#video=x.mp4')
    expect(ownKey(video, WEB_SOURCE, true)).toBeUndefined()
    expect(ownKey(video, 'fstream', false)).toBeUndefined()
    expect(ownKey({ ...video, path: 'a/b.mkv' }, FOLDER_SOURCE, false)).toBe(fileKey('local', 'a/b.mkv'))
  })
})
