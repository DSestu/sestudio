import { afterEach, describe, expect, it, vi } from 'vitest'
import { holdPieces, piecesFrom, replaceHere, swapDue, type Hls } from './aiSwap'

describe('swapDue', () => {
  it('waits for a refetch to land before the next', () => {
    expect(swapDue(0, null, null)).toBe(true)
    expect(swapDue(3000, null, { when: 0, at: 2 })).toBe(false)
    expect(swapDue(7000, null, { when: 0, at: 2 })).toBe(true)
  })

  it('swaps once per place while paused, again after a seek or on playing', () => {
    expect(swapDue(0, 2, null)).toBe(true)
    expect(swapDue(60_000, 2, { when: 0, at: 2 })).toBe(false)
    expect(swapDue(60_000, 30, { when: 0, at: 2 })).toBe(true)
    expect(swapDue(60_000, null, { when: 0, at: 2 })).toBe(true)
  })
})

/** hls.js, with four pieces of 6 s and a loader that says it was used. */
function fakeHls() {
  const network = vi.fn()
  class Loader {
    stats = { aborted: false, loaded: 0, total: 0, loading: { start: 0, first: 0, end: 0 } }
    load(...args: unknown[]) { network(...args) }
  }
  const heard = new Set<(event: string, data: { frag: { start: number; duration: number } }) => void>()
  const hls = {
    levels: [{ details: { fragments: [0, 1, 2, 3].map(i => ({ start: i * 6, duration: 6, url: `/${i}.ts` })) } }],
    loadLevel: 0, manualLevel: -1, currentLevel: 0, media: null, config: { loader: Loader },
    on: (_, f) => { heard.add(f) }, off: (_, f) => { heard.delete(f) },
  } as Hls
  return { hls, network, buffered: (start: number) => heard.forEach(f => f('', { frag: { start, duration: 6 } })) }
}

describe('a pause', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks for the piece it stopped in and the two after it', () => {
    const { hls } = fakeHls()
    expect(piecesFrom(hls, 6)).toEqual(['/1.ts', '/2.ts', '/3.ts'])
    expect(piecesFrom(hls, 20)).toEqual(['/3.ts'])
    expect(piecesFrom(hls, 30)).toEqual([])
    expect(piecesFrom(hls, 6, 1)).toEqual(['/1.ts'])
  })

  it('gives hls.js each piece held once, and the rest from the network', async () => {
    const { hls, network } = fakeHls()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('piece')))
    expect(await holdPieces(hls, ['/1.ts'], new AbortController().signal)).toBe(true)
    const load = (url: string) => {
      const onSuccess = vi.fn()
      new hls.config.fLoader().load({ url }, {}, { onSuccess })
      return Promise.resolve().then(() => onSuccess)
    }
    expect((await load('/1.ts')).mock.calls[0][0].data.byteLength).toBe(5)
    expect(network).not.toHaveBeenCalled()
    expect(await load('/1.ts')).not.toHaveBeenCalled()
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('leaves what is buffered when a piece cannot be had', async () => {
    const { hls } = fakeHls()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    expect(await holdPieces(hls, ['/1.ts'], new AbortController().signal)).toBe(false)
    expect(hls.config.fLoader).toBeUndefined()
  })

  it('has the browser read the new piece, unless it plays on meanwhile, but slowed', () => {
    for (const [paused, playbackRate] of [[true, 1], [false, 1], [false, 0.25]] as const) {
      const { hls, buffered } = fakeHls()
      const seeks: number[] = []
      hls.media = {
        paused, playbackRate, get currentTime() { return 8 }, set currentTime(at: number) { seeks.push(at) },
      } as unknown as HTMLMediaElement
      replaceHere(hls)
      expect(hls.currentLevel).toBe(-1)
      buffered(0)  // not the one it is in
      expect(seeks).toEqual([])
      buffered(6)
      buffered(12)
      expect(seeks).toEqual(paused || playbackRate < 1 ? [8] : [])
    }
  })
})
