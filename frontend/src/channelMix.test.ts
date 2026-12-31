import { describe, expect, it } from 'vitest'
import type { VideoInfo } from './api'
import { channelMix } from './channelMix'

const v = (url: string) => ({ title: url, page_url: url } as VideoInfo)
const latest = Array.from({ length: 30 }, (_, i) => v(`n${i}`))
const urls = (videos: VideoInfo[]) => videos.map(x => x.page_url)

describe('channelMix', () => {
  it('shows newest, popular and older videos in turn, each once, without the open one', () => {
    const popular = [v('n1'), v('n9'), v('open'), ...Array.from({ length: 12 }, (_, i) => v(`p${i}`))]
    const all = urls(channelMix([v('open'), ...latest], popular, 'open'))
    const shown = all.slice(0, 12)
    expect(shown.filter((_, i) => i % 3 === 0)).toEqual(['n0', 'n1', 'n2', 'n3'])
    expect(shown.filter((_, i) => i % 3 === 1).every(u => u === 'n9' || u.startsWith('p'))).toBe(true)
    expect(shown.filter((_, i) => i % 3 === 2).every(u => u.startsWith('n'))).toBe(true)
    expect([...all].sort()).toEqual([...urls(latest), ...urls(popular).filter(u => u.startsWith('p'))].sort())
  })

  it('stays newest first without a popular list', () => {
    expect(urls(channelMix(latest, [], 'n0'))).toEqual(urls(latest.slice(1)))
  })
})
