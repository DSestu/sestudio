import { describe, expect, it } from 'vitest'
import type { DownloadItem, DownloadJob, MediaOptions } from './api'
import { firstImprove, improvedName, improvesOf, improveStep, improveTime, playerImprove, slowedNote, totalLength, workTime } from './improve'

const film: MediaOptions = {
  heights: [1080, 720, 480], bandwidths: [5e6, 2e6, 1e6], fps: 23.98, frame_rates: [30, 60], ai: 'ready',
  drawable_rates: [30, 60, 120], file_speeds: [[4, 9, 16], [2, 4, 8], [1, 2, 4]],
}
const item = (name: string) => ({ episode_name: name }) as DownloadItem

describe('what Improved starts from', () => {
  it('is what the player is set to', () => {
    expect(playerImprove(film, undefined, 60)).toEqual({ fps: 60, height: 0 })
    expect(playerImprove(film, 720, 0)).toEqual({ fps: 0, height: 720 })
    expect(playerImprove(film, 480, 120)).toEqual({ fps: 120, height: 480 }) // too slow live, not for a file
  })
  it('is nothing for the source, for Auto, or for a rate the video has', () => {
    for (const [quality, fps] of [[undefined, 0], [0, 0], [1080, 0], [undefined, 24]] as const) {
      expect(playerImprove(film, quality, fps)).toBeNull()
    }
    expect(playerImprove(null, 720, 60)).toBeNull()
  })
  it('is else the first rate worth drawing, or without AI the next size', () => {
    expect(firstImprove(film)).toEqual({ fps: 60, height: 0 })
    expect(firstImprove({ ...film, ai: 'no_gpu' })).toEqual({ fps: 0, height: 720 })
    expect(improvesOf({ ...film, ai: 'no_gpu' }).rates).toEqual([])
  })
})

it('names the new file as the server does', () => {
  expect(improvedName('S01E01 - One.mp4', { fps: 60, height: 0 })).toBe('S01E01 - One (60 fps AI).mp4')
  expect(improvedName('Mr. Robot.mkv', { fps: 60, height: 720 })).toBe('Mr. Robot (60 fps AI, 720p).mkv')
  expect(improvedName('Film.mp4', { fps: 0, height: 480 })).toBe('Film (480p).mp4')
  expect(improvedName('Film.mp4', { fps: 60, height: 720, speed: 0.25 })).toBe('Film (60 fps AI, 720p, 0.25x).mp4')
  expect(improvedName('Film.mp4', { fps: 0, height: 0, speed: 1 })).toBe('Film.mp4')
})

it('says how long the work takes, when it knows', () => {
  expect(improveTime(film, { fps: 60, height: 0 }, 3600)).toBe(1800)
  expect(improveTime(film, { fps: 60, height: 480 }, 3600)).toBe(450)
  expect(improveTime(film, { fps: 0, height: 480 }, 3600)).toBeNull()
  expect(improveTime(film, { fps: 60, height: 0 }, 0)).toBeNull()
  expect([20, 1500, 7500].map(workTime)).toEqual(['under a minute', '25 min', '2 h 5 min'])
})

it('counts an unknown length as the open video', () => {
  const lengths: Record<string, number> = { a: 100 }
  const of = (i: DownloadItem) => lengths[i.episode_name] ?? 0
  expect(totalLength([item('a'), item('b')], of, 60)).toBe(160)
  expect(totalLength([item('a'), item('b')], of, 0)).toBe(0)
})

it('says what a job is doing', () => {
  const job = (phase: string, eta = '') => improveStep({ phase, eta, progress: 12.4 } as DownloadJob)
  expect(job('waiting')).toBe('Waiting to improve')
  expect(job('improving')).toBe('Improving 12%')
  expect(job('improving', '18 min')).toBe('Improving 12%, 18 min left')
  expect(job('paused')).toBe('Paused while someone is watching')
  expect(job('processing')).toBeNull()
  const voices = (phase: string, detail = '') => improveStep({ phase, detail, eta: '7 min', progress: 46, prepare: ['fr', 'subs_fr'] } as DownloadJob)
  expect(voices('preparing')).toBe('French voices, French subtitles 46%, 7 min left')
  expect(voices('waiting')).toBe('French voices, French subtitles: waiting for its turn')
  expect(voices('paused', 'Waiting for the graphics card')).toBe('Waiting for the graphics card')
})

it('says how long a slowed file lasts, and what is left of its sound', () => {
  expect(slowedNote(1, 2340)).toBe('')
  expect(slowedNote(0.25, 2355)).toBe('The new file lasts 2 h 37 min instead of 39 min, with no sound.')
  expect(slowedNote(0.5, 2340)).toBe('The new file lasts 1 h 18 min instead of 39 min, with slowed sound.')
  expect(slowedNote(0.75, 0, true)).toBe('The new files last 1.3 times as long, with slowed sound.')
})
