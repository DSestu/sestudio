import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlayableEpisode } from './providers'

const reply = (status: number, body: unknown = {}) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))

let mode: typeof import('./privateMode')
// Leaving private mode reloads the page, so each test starts on a fresh one.
beforeEach(async () => {
  localStorage.clear()
  // A real one would reach the pages other tests left behind.
  vi.stubGlobal('BroadcastChannel', class { postMessage() {} })
  vi.resetModules()
  mode = await import('./privateMode')
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('isPrivateCommand', () => {
  it.each(['/private', '  /Private ', '/PRIVATE\n'])('matches %j', t => expect(mode.isPrivateCommand(t)).toBe(true))
  it.each(['private', '/private now', '/privat', ''])('rejects %j', t => expect(mode.isPrivateCommand(t)).toBe(false))
})

describe('tryUnlock', () => {
  it('is true on 200 and opens private mode', async () => {
    vi.stubGlobal('fetch', reply(200, { open: true }))
    expect(await mode.tryUnlock('velvet')).toBe(true)
    expect(mode.privateOpenNow()).toBe(true)
  })
  it('is false on 401', async () => {
    vi.stubGlobal('fetch', reply(401, { detail: 'no' }))
    expect(await mode.tryUnlock('nope')).toBe(false)
    expect(mode.privateOpenNow()).toBe(false)
  })
  it('is false, without throwing, when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    expect(await mode.tryUnlock('x')).toBe(false)
  })
})

describe('submitSearch', () => {
  it('runs the normal search on a wrong phrase', async () => {
    vi.stubGlobal('fetch', reply(401))
    const normal = vi.fn(), done = vi.fn()
    await mode.submitSearch('dune', normal, done)
    expect(normal).toHaveBeenCalledOnce()
    expect(done).not.toHaveBeenCalled()
  })
  it('swallows the term on a right phrase: no normal search', async () => {
    vi.stubGlobal('fetch', reply(200))
    const normal = vi.fn(), done = vi.fn()
    await mode.submitSearch('velvet', normal, done)
    expect(normal).not.toHaveBeenCalled()
    expect(done).toHaveBeenCalledOnce()
  })
  it('/private never reaches the server or the normal search', async () => {
    const f = reply(401)
    vi.stubGlobal('fetch', f)
    const normal = vi.fn(), done = vi.fn()
    await mode.submitSearch('/private', normal, done)
    expect(f).not.toHaveBeenCalled()
    expect(normal).not.toHaveBeenCalled()
    expect(done).toHaveBeenCalledOnce()
  })
})

describe('memory only while open', () => {
  const ep = { series_name: 'Secret', season: 1, number: 1, title: 'T', page_url: 'p', lang: 'vf', source: 's' } as PlayableEpisode
  it('writes localStorage while closed, and not from the unlock to the reload', async () => {
    const { setStorageChoice } = await import('./storageChoice')
    const { saveProgress } = await import('./watchState')
    setStorageChoice('local')
    expect(localStorage.length).toBe(1)
    localStorage.clear()
    vi.stubGlobal('fetch', reply(200))
    await mode.tryUnlock('velvet')
    setStorageChoice('private-1')
    saveProgress(ep, 120, 1000)
    await mode.lock()
    // The page is still there until the reload: what it saves last must not land either.
    saveProgress(ep, 130, 1000)
    expect(localStorage.length).toBe(0)
  })
})

describe('lock', () => {
  it('ends the hooks first, then asks again until the server took it', async () => {
    vi.stubGlobal('fetch', reply(200))
    await mode.tryUnlock('velvet')
    vi.useFakeTimers()
    const order: string[] = []
    mode.onLock(() => order.push('hook'))
    const answers = [null, 500, 200]
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      order.push(url)
      const status = answers.shift()
      if (!status) throw new TypeError('offline')
      return new Response('{}', { status })
    }))
    let left = false
    const done = mode.lock().then(() => { left = true })
    await vi.advanceTimersByTimeAsync(1500)
    expect(left).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(order).toEqual(['hook', ...Array(3).fill('/api/private/lock')])
  })
  it('leaves the wipe of the browser cache to the page after the reload', async () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => { kept.set(k, v) },
      removeItem: (k: string) => { kept.delete(k) },
    })
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    const f = reply(200, { open: true })
    vi.stubGlobal('fetch', f)
    await mode.tryUnlock('velvet')
    await mode.lock()
    expect(f.mock.lastCall?.[0]).toBe('/api/private/lock')
    expect(reload).toHaveBeenCalledOnce()
    const { finishLocking } = await import('./components/private/bigLock')
    finishLocking()
    expect(f.mock.lastCall?.[0]).toBe('/api/private/lock?wipe=true')
    f.mockClear()
    finishLocking() // a page that does not come from a lock wipes nothing
    expect(f).not.toHaveBeenCalled()
  })
  it('asks once when tapped twice', async () => {
    vi.stubGlobal('fetch', reply(200))
    await mode.tryUnlock('velvet')
    const f = reply(200)
    vi.stubGlobal('fetch', f)
    await Promise.all([mode.lock(), mode.lock()])
    expect(f).toHaveBeenCalledOnce()
  })
})

describe('a page that goes away', () => {
  const sendBeacon = vi.fn()
  let kept: Map<string, string>
  /** A page of the same tab: what the one before left in sessionStorage is there. */
  const page = async (answer: unknown) => {
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('navigator', { sendBeacon })
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => { kept.set(k, v) },
      removeItem: (k: string) => { kept.delete(k) },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(answer))))
    vi.resetModules()
    mode = await import('./privateMode')
  }
  beforeEach(() => { kept = new Map(); sendBeacon.mockClear() })

  it('is still open after a refresh, from the first line on', async () => {
    await page({ set: true, open: true })
    await mode.tryUnlock('velvet')
    window.dispatchEvent(new Event('pagehide'))
    expect(sendBeacon).toHaveBeenCalledWith('/api/private/lock?wipe=true&leaving=true')
    await page({ set: true, open: true })
    expect(mode.privateOpenNow()).toBe(true)
    expect(kept.size).toBe(0)
  })
  it('locks for good when it goes away while locking', async () => {
    await page({ set: true, open: true })
    await mode.tryUnlock('velvet')
    const done = mode.lock()
    window.dispatchEvent(new Event('pagehide'))
    expect(sendBeacon.mock.calls).toEqual([['/api/private/lock']])
    expect(kept.has('sestudio.private')).toBe(false)
    await done
  })
  it('says nothing when private mode is closed', async () => {
    await page({ set: true, open: false })
    window.dispatchEvent(new Event('pagehide'))
    expect(sendBeacon).not.toHaveBeenCalled()
  })
})

describe('a page in the background', () => {
  const MIN = 60_000
  let hidden: boolean, left: number, asked: string[]
  let videos: { paused: boolean, readyState: number }[]
  let tab: { onmessage?: () => void, postMessage: () => void }
  const show = (on: boolean) => { hidden = !on; document.dispatchEvent(new Event('visibilitychange')) }
  beforeEach(async () => {
    vi.useFakeTimers()
    hidden = false; left = 300; asked = []; videos = []
    tab = { postMessage: vi.fn() }
    vi.stubGlobal('BroadcastChannel', function () { return tab })
    const doc = Object.assign(new EventTarget(), { querySelectorAll: () => videos })
    Object.defineProperty(doc, 'hidden', { get: () => hidden })
    // `bigLock` draws nothing without a real page.
    vi.doMock('./components/private/bigLock', () => ({
      reloadLocked: vi.fn(), sayWaiting: vi.fn(), showLocking: vi.fn(async () => {}), showUnlocked: vi.fn(),
    }))
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', Object.assign(new EventTarget(), { document: doc }))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      asked.push(url)
      return new Response(JSON.stringify({ set: true, open: left > 0, left }))
    }))
    vi.resetModules()
    mode = await import('./privateMode')
    await mode.tryUnlock('velvet')
    await vi.advanceTimersByTimeAsync(0)
    asked = []
  })
  afterEach(() => { vi.doUnmock('./components/private/bigLock') })
  const locks = () => asked.filter(u => u === '/api/private/lock').length

  it('keeps the session only while it is on the screen', async () => {
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked).toEqual(['/api/private/state'])
    show(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked.at(-1)).toBe('/api/private/state?away=true')
  })
  it('locks at the end of its time, even with no answer from the server', async () => {
    show(false)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      asked.push(url)
      if (url !== '/api/private/lock') throw new TypeError('offline')
      return new Response('{}')
    }))
    await vi.advanceTimersByTimeAsync(4 * MIN)
    expect(locks()).toBe(0)
    await vi.advanceTimersByTimeAsync(1.5 * MIN)
    expect(locks()).toBe(1)
  })
  it('locks at once when it comes back after a sleep', () => {
    show(false)
    vi.setSystemTime(Date.now() + 6 * MIN)
    show(true)
    expect(locks()).toBe(1)
  })
  it('stays open when it comes back in time', () => {
    show(false)
    vi.setSystemTime(Date.now() + 4 * MIN)
    show(true)
    expect(locks()).toBe(0)
  })
  it('counts as in use while something plays', async () => {
    let playing = true
    mode.openWhile(() => playing)
    show(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked.at(-1)).toBe('/api/private/state')
    playing = false
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked.at(-1)).toBe('/api/private/state?away=true')
  })
  it('still locks after 30 minutes without a tap, though it asks all the time', async () => {
    await vi.advanceTimersByTimeAsync(29 * MIN)
    expect(locks()).toBe(0)
    await vi.advanceTimersByTimeAsync(1.5 * MIN)
    expect(locks()).toBe(1)
  })
  it('does not count the 30 minutes while a video plays, then starts them in full', async () => {
    const video = { paused: false, readyState: 4 }
    videos = [video]
    await vi.advanceTimersByTimeAsync(95 * MIN)
    expect(locks()).toBe(0)
    await vi.advanceTimersByTimeAsync(9_000) // it stops between two checks
    video.paused = true
    await vi.advanceTimersByTimeAsync(30 * MIN)
    expect(locks()).toBe(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(locks()).toBe(1)
  })
  it('does not count them while a sound plays', async () => {
    let heard = true
    mode.openWhile(() => heard)
    await vi.advanceTimersByTimeAsync(45 * MIN)
    expect(locks()).toBe(0)
    heard = false
    await vi.advanceTimersByTimeAsync(30.5 * MIN)
    expect(locks()).toBe(1)
  })
  it('counts them for a video that is stuck, though it is not paused', async () => {
    videos = [{ paused: false, readyState: 2 }]
    await vi.advanceTimersByTimeAsync(30.5 * MIN)
    expect(locks()).toBe(1)
  })
  it('looks at the video in the floating window, open is not enough', async () => {
    const { setPiPWindow } = await import('./pipSession')
    const video = { paused: false, readyState: 4 }
    setPiPWindow({ document: { querySelectorAll: () => [video] } } as unknown as Window)
    await vi.advanceTimersByTimeAsync(45 * MIN)
    expect(locks()).toBe(0)
    video.paused = true
    show(false)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(asked.at(-1)).toBe('/api/private/state') // the 5 minutes: still in use
    await vi.advanceTimersByTimeAsync(30.5 * MIN)
    expect(locks()).toBe(1)
  })
  it('stays open while another tab plays, and tells the others when it does', async () => {
    await vi.advanceTimersByTimeAsync(29 * MIN)
    expect(tab.postMessage).not.toHaveBeenCalled()
    tab.onmessage?.()
    await vi.advanceTimersByTimeAsync(29 * MIN)
    expect(locks()).toBe(0)
    videos = [{ paused: false, readyState: 4 }]
    await vi.advanceTimersByTimeAsync(10_000)
    expect(tab.postMessage).toHaveBeenCalledOnce()
  })
  it('locks by hand while a video plays', async () => {
    videos = [{ paused: false, readyState: 4 }]
    await mode.lock()
    expect(locks()).toBe(1)
  })
})
