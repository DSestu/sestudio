import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PlayableEpisode } from './providers'

const PLAYS = { connected: true, answering: true, state: 'PLAYING', position: 10, duration: 100, volume: 0.5, device: 'Salon', quality: 720, fps: 48 }
let answer: () => unknown
let sent: string[]

// Its state is the module's own: a fresh one each time.
let dlna: typeof import('./dlnaControl')
let castState: typeof import('./castState')
beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  // Before there is a window: the private mode listens to it as it loads.
  dlna = await import('./dlnaControl')
  castState = await import('./castState')
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', { hidden: false })
  sent = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    sent.push(url)
    const said = answer()
    if (said instanceof Error) throw said
    return { ok: said !== 502, status: 200, json: async () => said }
  }))
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms)

it('with no cast, keeps looking every 15 s so a cast started elsewhere shows up', async () => {
  answer = () => ({ connected: false })
  await dlna.refreshDlna()
  expect(sent).toHaveLength(1)
  await later(15000)
  expect(sent).toHaveLength(2)
})

it('says what the TV is sent', async () => {
  answer = () => PLAYS
  await dlna.refreshDlna()
  expect(dlna.getDlnaState()).toMatchObject({ reach: 'ok', device: 'Salon', quality: 720, fps: 48, fallen: false })
})

it('keeps the remote through a silent TV and a silent server, and comes back', async () => {
  answer = () => PLAYS
  await dlna.refreshDlna()
  answer = () => ({ ...PLAYS, answering: false, position: 0 })
  await later(2000)
  expect(dlna.getDlnaState()).toMatchObject({ connected: true, reach: 'ok', position: 10 })
  await later(1000)
  expect(dlna.getDlnaState()).toMatchObject({ connected: true, reach: 'tv' })
  answer = () => PLAYS
  await later(1000)
  expect(dlna.getDlnaState().reach).toBe('ok')
  answer = () => new Error('offline')
  await later(60_000)
  expect(dlna.getDlnaState()).toMatchObject({ connected: true, reach: 'server' })
  answer = () => ({ connected: false })
  await later(1000)
  expect(dlna.getDlnaState().connected).toBe(false)
})

it('says a command the TV did not take', async () => {
  answer = () => PLAYS
  await dlna.refreshDlna()
  expect(await dlna.dlnaPause()).toBe(true)
  expect(castState.castNotice()).toBeNull()
  answer = () => 502
  expect(await dlna.dlnaPause()).toBe(false)
  expect(castState.castNotice()).toBe('The TV did not pause')
  answer = () => new Error('offline')
  expect(await dlna.dlnaSeek(50)).toBe(false)
})

it('shows the volume at once, and an answer from before does not move it back', async () => {
  answer = () => PLAYS
  await dlna.refreshDlna()
  dlna.dlnaSetVolume(0.8)
  expect(dlna.getDlnaState().volume).toBe(0.8)
  await later(500)
  expect(dlna.getDlnaState().volume).toBe(0.8)
  await later(4000)
  expect(dlna.getDlnaState().volume).toBe(0.5)
})

it('keeps the position of the video before out of the next one\'s progress', async () => {
  const session = await import('./playbackSession')
  const watch = await import('./watchState')
  const ep = (number: number) => ({ number, title: `Ep ${number}`, series_name: 'Sintel', season: 1, page_url: 'p', lang: 'vo', embed_urls: {} }) as unknown as PlayableEpisode
  answer = () => ({ ...PLAYS, position: 50 })
  session.startCastSession(ep(1), 'dlna')
  await dlna.refreshDlna()
  await later(10_000)
  expect(watch.getProgress(ep(1))?.position).toBe(50)
  // The next one is being sent, for as long as that takes.
  session.updateCastEpisode(ep(2))
  await later(20_000)
  expect(watch.getProgress(ep(2))).toBeUndefined()
  // Taken: the TV may say the old position once more, then its own.
  session.updateCastEpisode(ep(2), Date.now())
  await later(2000)
  expect(watch.getProgress(ep(2))).toBeUndefined()
  answer = () => ({ ...PLAYS, position: 40 })
  await later(10_000)
  expect(watch.getProgress(ep(2))?.position).toBe(40)
})
