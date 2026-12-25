import { describe, expect, it } from 'vitest'
import type { VideoInfo } from './api'
import { linkHost, linkSource, pageCount, pageMeta, uploadCadence } from './videoLinks'

describe('linkSource', () => {
  it('recognises YouTube and Twitch links', () => {
    expect(linkSource('https://www.youtube.com/watch?v=abc')).toBe('youtube')
    expect(linkSource(' https://youtu.be/abc ')).toBe('youtube')
    expect(linkSource('https://m.twitch.tv/videos/1')).toBe('twitch')
  })
  it('hands any other web address to the web source', () => {
    expect(linkSource('https://notyoutube.com/watch')).toBe('web')
    expect(linkSource(' http://example.org/a.mp4 ')).toBe('web')
    expect(linkHost(' https://www.example.org/a.mp4')).toBe('example.org')
  })
  it('leaves titles to the search', () => {
    expect(linkSource('dune')).toBeNull()
    expect(linkSource('alien: romulus')).toBeNull()
    expect(linkSource('file:///etc/passwd')).toBeNull()
  })
})

describe('uploadCadence', () => {
  const at = (days: number[]) => days.map(d => ({ timestamp: 1_700_000_000 - d * 86_400 }) as never)
  it('reads the typical gap between uploads', () => {
    expect(uploadCadence(at([0, 4, 8, 12]))).toBe('new video every ~4 days')
    expect(uploadCadence(at([0, 1, 2]), 'stream')).toBe('new stream every day')
  })
  it('says nothing with too few dates', () => {
    expect(uploadCadence(at([0, 4]))).toBe('')
  })
})

describe('a page of several videos', () => {
  const page = (v: Partial<VideoInfo>) => ({ duration: 0, ...v }) as VideoInfo
  it('counts what is read of what is listed', () => {
    expect(pageCount(page({ count: 5, listed: 5 }))).toBe('5 videos')
    expect(pageCount(page({ count: 50, listed: 120 }))).toBe('50 of 120 videos')
  })
  it('says the order only when it is by length, and the length only when known', () => {
    expect(pageMeta(page({ longest_first: true, duration: 6960 }))).toBe('Longest first · 1 h 56 in all')
    expect(pageMeta(page({ duration: 3590 }))).toBe('1 h 00 in all')
    expect(pageMeta(page({ duration: 95 }))).toBe('2 min in all')
    expect(pageMeta(page({ longest_first: true }))).toBe('Longest first')
    expect(pageMeta(page({}))).toBe('')
  })
})
