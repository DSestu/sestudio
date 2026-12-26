import { describe, expect, it } from 'vitest'
import { etaOf, inOrder, nameOfJob } from './mediaDownloads'

describe('mediaDownloads', () => {
  it('names a job by its show and episode, else by its file', () => {
    expect(nameOfJob({ episode_name: 'S01E07 - Le permis.mp4', series: 'H' })).toBe('H · S1 E7')
    expect(nameOfJob({ episode_name: 'Test Show S02 E03.mkv', series: '' })).toBe('Test Show · S2 E3')
    expect(nameOfJob({ episode_name: 'Dune.mp4', series: 'Dune' })).toBe('Dune')
    expect(nameOfJob({ episode_name: 'A talk.mp4', series: 'Some channel' })).toBe('Some channel · A talk')
  })

  it('says how long is left in minutes', () => {
    expect(etaOf('05:12')).toBe('6 min left')
    expect(etaOf('1:02:03')).toBe('1 h 03 left')
    expect(etaOf('Unknown')).toBe('')
  })

  it('puts what runs first, then the last to finish', () => {
    const jobs = [
      { id: 'a', status: 'done', at: 1 }, { id: 'b', status: 'queued', at: 0 },
      { id: 'c', status: 'failed', at: 5 }, { id: 'd', status: 'downloading', at: 0 },
    ]
    expect(inOrder(jobs, j => j.at).map(j => j.id)).toEqual(['b', 'd', 'c', 'a'])
  })
})
