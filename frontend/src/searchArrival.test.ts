import { afterEach, describe, expect, it, vi } from 'vitest'
import { cachedSearchSources, searchSeasonsCached, type SeasonCard } from './api'
import { appendNew, splitLate } from './searchArrival'

const card = (newsid: string, more: Partial<SeasonCard> = {}) => ({ newsid, series_name: newsid, ...more }) as SeasonCard
const ids = (cards: SeasonCard[]) => cards.map(c => c.newsid)

describe('late results', () => {
  it('go after what is shown, whatever order the sources are in', () => {
    expect(ids(appendNew([card('b'), card('c')], [card('a'), card('b'), card('c')]))).toEqual(['b', 'c', 'a'])
  })

  it('keep a card in place when a late source becomes its face', () => {
    const merged = [card('late', { alts: [card('shown')] }), card('new'), card('s1', { seasons: [card('s2')] })]
    const [early, late] = splitLate(merged, new Set(['shown', 's2']))
    expect(ids(early)).toEqual(['late', 's1'])
    expect(ids(late)).toEqual(['new'])
    expect(splitLate(merged, null)).toEqual([merged, []])
  })
})

describe('streamed search', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A server sending these chunks, as fetch would hand them over. */
  function serve(chunks: string[], cut = false) {
    const body = new ReadableStream<Uint8Array>({
      async start(c) {
        for (const chunk of chunks) {
          await new Promise(r => setTimeout(r))
          c.enqueue(new TextEncoder().encode(chunk))
        }
        await new Promise(r => setTimeout(r))
        if (cut) c.error(new Error('cut'))
        else c.close()
      },
    })
    const fetch = vi.fn(async () => new Response(body))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }
  const asked = `${JSON.stringify({ sources: [{ id: 'slow', name: 'Slow' }, { id: 'quick', name: 'Quick' }] })}\n`
  const answer = (id: string, status: string, cards: SeasonCard[]) =>
    `${JSON.stringify({ cards, source: { id, name: id, status, count: cards.length, ms: 1 } })}\n`

  it('hands over each answer as it lands, in the sources’ order, from one request', async () => {
    const quick = answer('quick', 'ok', [card('q')])
    // Split mid-line: a chunk is not a line.
    const fetch = serve([asked, quick.slice(0, 20), quick.slice(20), answer('slow', 'ok', [card('s')])])
    const seen: string[][] = []
    const states: string[][] = []
    const first = searchSeasonsCached('dune', cards => {
      seen.push(ids(cards))
      states.push(cachedSearchSources('dune').map(s => s.status))
    })
    const second = searchSeasonsCached('dune')
    expect(ids(await first)).toEqual(['s', 'q'])
    expect(ids(await second)).toEqual(['s', 'q'])
    expect(seen).toEqual([[], ['q'], ['s', 'q']])
    expect(states).toEqual([['pending', 'pending'], ['pending', 'ok'], ['ok', 'ok']])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps what arrived when the connection is cut', async () => {
    serve([asked, answer('quick', 'ok', [card('q')])], true)
    expect(ids(await searchSeasonsCached('cut'))).toEqual(['q'])
    expect(cachedSearchSources('cut').map(s => s.status)).toEqual(['failed', 'ok'])
  })

  it('fails when no source answered, and asks again next time', async () => {
    const fetch = serve([asked, answer('quick', 'failed', []), answer('slow', 'timeout', [])])
    await expect(searchSeasonsCached('down')).rejects.toThrow()
    expect(cachedSearchSources('down')).toEqual([])
    await searchSeasonsCached('down').catch(() => {})
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
