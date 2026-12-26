import { describe, expect, it } from 'vitest'
import { browseFile, clock, crumbsOf, joinPath, parentPath, videosOf } from './browsePath'

describe('browse paths', () => {
  it('joins and climbs', () => {
    expect(joinPath('', 'Séries')).toBe('Séries')
    expect(joinPath('Séries', 'South Park')).toBe('Séries/South Park')
    expect(parentPath('Séries/South Park')).toBe('Séries')
    expect(parentPath('Séries')).toBe('')
    expect(parentPath('')).toBe('')
  })

  it('builds the breadcrumb', () => {
    expect(crumbsOf('')).toEqual([])
    expect(crumbsOf('a/b')).toEqual([{ name: 'a', path: 'a' }, { name: 'b', path: 'a/b' }])
  })

  it('keys a file like any other downloaded file', () => {
    const f = { name: 'e1.mkv', size: 5, mtime: 9, path: 'a/e1.mkv' }
    expect(browseFile('nas', f)).toMatchObject({ path: 'nas:a/e1.mkv', rel: 'a/e1.mkv', storage: 'nas', title: 'e1.mkv' })
    expect(browseFile('local', f).path).toBe('a/e1.mkv')
  })

  it('tells sound from video', () => {
    const video = { name: 'e1.mkv', size: 5, mtime: 9, path: 'e1.mkv' }
    const audio = { name: 'c1.mp3', size: 5, mtime: 9, path: 'c1.mp3', kind: 'audio' as const }
    expect(browseFile('nas', audio).kind).toBe('audio')
    expect(browseFile('nas', video)).not.toHaveProperty('kind')
    expect(videosOf([video, audio])).toEqual([video])
  })

  it('formats a resume point', () => {
    expect(clock(95)).toBe('1:35')
    expect(clock(3725)).toBe('1:02:05')
    expect(clock(18728)).toBe('5:12:08')
    expect(clock(-3)).toBe('0:00')
  })
})
