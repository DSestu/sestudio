import { beforeEach, expect, it, vi } from 'vitest'
import type { OnScreen } from './soundOnTv'

const tv = vi.hoisted(() => ({
  state: {} as OnScreen, changed: () => {},
  sendSound: vi.fn(async () => {}), changeSound: vi.fn(async () => {}),
  playThere: vi.fn(), seekThere: vi.fn(), stopThere: vi.fn(),
}))
vi.mock('./soundOnTv', () => ({ ...tv, screenState: () => tv.state, onScreens: (f: () => void) => { tv.changed = f } }))
const asked = vi.hoisted(() => ({ cast: vi.fn(async () => '' as string | null) }))
vi.mock('./castLock', () => ({ askCast: asked.cast }))
vi.mock('./api', async real => ({
  ...await real<typeof import('./api')>(),
  heardIn: async () => ({ lines: [], read: [], language: 'en', duration: 600 }),
  ribbonsOf: async () => [{ path: 'Talks/1.mp3' }, { path: 'Talks/2.mp3' }],
  getPreference: async () => null,
  putPreference: async () => {},
  voicesState: async () => ({ dub: true, subtitles: true, balance: true }),
}))

class Sound extends EventTarget {
  paused = true; ended = false; duration = 600; currentTime = 0; playbackRate = 1; defaultPlaybackRate = 1; src = ''; preload = ''
  play() { this.paused = false; this.dispatchEvent(new Event('playing')); return Promise.resolve() }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')) }
}
const ON = { on: 'dlna', device: 'Salon', udn: 'u1' } as const
/** The TV says this. */
const says = (state: Partial<OnScreen>) => { tv.state = { ...tv.state, ...state }; tv.changed() }

let p: typeof import('./listenPlayer')
let queue: typeof import('./castQueue')
let here: Sound
beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('addEventListener', () => {})
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, querySelectorAll: () => [] })
  vi.stubGlobal('Audio', class extends Sound { constructor() { super(); here = this } }) // eslint-disable-line @typescript-eslint/no-this-alias
  tv.state = { connected: false, media: '', playing: false, stopped: true, at: 0, length: 0 }
  p = await import('./listenPlayer')
  queue = await import('./castQueue')
  await p.listenTo('local', 'Talks/1.mp3', { at: 100 })
  await vi.advanceTimersByTimeAsync(10)
})

async function send() {
  await p.sendTo(ON, '')
  tv.state = { connected: true, media: '/api/downloaded/file?path=Talks%2F1.mp3', playing: true, stopped: false, at: 100, length: 600 }
  await vi.advanceTimersByTimeAsync(3000)
}

it('goes silent here once the TV plays, and its place follows the TV', async () => {
  expect(here.paused).toBe(false)
  await send()
  expect(tv.sendSound).toHaveBeenCalledWith(ON, '/api/downloaded/file?path=Talks%2F1.mp3', expect.objectContaining({ title: '1', folder: 'Talks', at: 100 }))
  expect(here.paused).toBe(true)
  expect(p.listening()).toMatchObject({ screen: ON, playing: true })
  expect(p.position()).toBeCloseTo(103)
  // A whole second told a little late does not take the words back.
  says({ at: 102 })
  expect(p.position()).toBeCloseTo(103)
  says({ at: 300 })
  expect(p.position()).toBeCloseTo(300)
})

it('moves by seconds, and through the speeds one at a time up to the last', async () => {
  p.nudge(-5)
  expect(p.position()).toBeCloseTo(95)
  for (const speed of [1.2, 1.5, 1.5]) {
    p.faster(1)
    expect(p.listening()!.choice.speed).toBe(speed)
  }
  p.faster(-1)
  expect(here.playbackRate).toBe(1.2)
  p.choose({ speed: 1 })
  await send()
  p.faster(1)
  expect(p.listening()!.choice.speed).toBe(1) // a TV plays at its own
})

it('is driven from here: pause, elsewhere in the file, another sound', async () => {
  await send()
  p.toggle()
  expect(tv.playThere).toHaveBeenLastCalledWith('dlna', false)
  expect(p.listening()!.playing).toBe(false)
  // What it still says of before that is not believed.
  says({ playing: true })
  expect(p.listening()!.playing).toBe(false)
  p.toggle()
  p.seek(400)
  expect(tv.seekThere).toHaveBeenLastCalledWith('dlna', 400)
  says({ at: 103 })
  expect(p.position()).toBeCloseTo(400)
  p.choose({ dub: 'fr' })
  await vi.advanceTimersByTimeAsync(10)
  expect(tv.changeSound).toHaveBeenCalledExactlyOnceWith('dlna', 'fr,0,', expect.closeTo(400, 1))
})

it('comes back here, paused at the same place, when the TV is gone', async () => {
  await send()
  tv.state = { ...tv.state, connected: false, at: 0 }
  tv.changed()
  expect(p.listening()).toMatchObject({ screen: null, playing: false })
  expect(here.currentTime).toBeCloseTo(103)
  expect(here.paused).toBe(true)
})

it('goes on here when asked to, and is not taken for a cast found again', async () => {
  await send()
  p.bringBack()
  expect(tv.stopThere).toHaveBeenCalledWith('dlna')
  p.toggle()
  tv.changed()
  expect(p.listening()!.screen).toBeNull()
})

it('sends the next file to the same TV', async () => {
  await send()
  says({ stopped: true, playing: false })
  await queue.castEnded()
  await vi.advanceTimersByTimeAsync(10)
  expect(p.listening()).toMatchObject({ path: 'Talks/2.mp3', screen: ON })
  expect(tv.sendSound).toHaveBeenLastCalledWith(ON, '/api/downloaded/file?path=Talks%2F2.mp3', expect.objectContaining({ at: 0 }))
})

it('leaves the TV as it is when the pass of another file is refused', async () => {
  await send()
  asked.cast.mockResolvedValueOnce(null)
  await p.listenTo('local', 'Talks/2.mp3')
  expect(p.listening()!.path).toBe('Talks/1.mp3')
})

it('says so, and stays here, when the TV refuses the next file', async () => {
  await send()
  tv.sendSound.mockRejectedValueOnce(new Error('no'))
  await p.listenTo('local', 'Talks/2.mp3')
  await vi.advanceTimersByTimeAsync(10)
  expect(p.listening()).toMatchObject({ screen: null, playing: false, error: 'The TV could not play it.' })
})

it('follows a TV that already plays it, after the page was loaded again', () => {
  here.pause()
  says({ connected: true, media: 'http://192.168.1.2:8080/api/downloaded/voiced.wav?path=Talks%2F1.mp3&ask=fr', playing: true, stopped: false, at: 250 })
  expect(p.listening()).toMatchObject({ playing: true, screen: { on: 'dlna' } })
  expect(p.position()).toBeCloseTo(250)
})

it('lets go of a TV that was sent something else', async () => {
  await send()
  says({ media: '/api/downloaded/tv?path=Film.mkv' })
  expect(p.listening()).toMatchObject({ screen: null, playing: false })
  expect(tv.stopThere).not.toHaveBeenCalled()
})
