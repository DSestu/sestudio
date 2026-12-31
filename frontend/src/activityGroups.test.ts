import { describe, expect, it } from 'vitest'
import type { ActivityItem, LiveStream, WatcherEvent } from './api'
import { mergeFirst } from './activity'
import { describeChannel, groupByDay, groupByWeek, langsOf, summarize } from './activityGroups'

const NOW = new Date(2026, 11, 21, 22, 0)
const today = Math.floor(new Date(2026, 11, 21, 20, 0).getTime() / 1000)
const yesterday = today - 86_400

const ev = (id: number, over: Partial<WatcherEvent> = {}): WatcherEvent => ({
  id, watcher_id: 1, watcher_kind: 'series_episodes', event_type: 'new_item', item_key: `k${id}`,
  title: `Episode ${id}`, subtitle: '', poster_url: '', created_at: today, read_at: null,
  job_id: null, download_state: '',
  ...over,
  data: { page_url: '/frieren', series_name: 'Frieren', kind: 'episode', season: 2, ...over.data },
})

/** An item, from its events newest first. */
const item = (...events: WatcherEvent[]): ActivityItem => ({ id: events[0].id, key: events[events.length - 1].id, events })

describe('groupByDay', () => {
  it('folds one title into one row per day and keeps channel items apart', () => {
    const days = groupByDay([
      item(ev(1, { data: { number: 6, lang: 'vf' } })),
      item(ev(2, { data: { number: 5, lang: 'vf' }, read_at: 10 })),
      item(ev(3, { watcher_kind: 'channel' }), ev(6, { watcher_kind: 'channel' })),
      item(ev(4, { watcher_kind: 'channel' })),
      item(ev(5, { created_at: yesterday, data: { number: 4, lang: 'vostfr' } })),
    ], NOW)
    expect(days.map(d => [d.label, d.rows.map(r => [r.unreadItems, r.events.map(e => e.id)])])).toEqual([
      ['Today', [[1, [1, 2]], [1, [3, 6]], [1, [4]]]],
      ['Yesterday', [[1, [5]]]],
    ])
  })
})

describe('groupByWeek', () => {
  it('starts weeks on Monday', () => {
    // NOW is a Monday, so yesterday is last week.
    const at = (days: number) => item(ev(days + 1, { watcher_kind: 'channel', created_at: today - days * 86_400 }))
    expect(groupByWeek([at(0), at(1), at(7), at(8)], NOW).map(w => [w.label.split(' ')[0], w.rows.length]))
      .toEqual([['This', 1], ['Last', 2], ['Week', 1]])
  })
})

describe('describeChannel', () => {
  const start = today - 7200
  const on = (id: number, who: string, kind: 'live' | 'video', over: Partial<WatcherEvent> = {}) => ev(id, {
    watcher_kind: 'channel', item_key: kind === 'live' ? `live:${start}` : `video:${id}`, ...over,
    data: { kind, source: 'twitch', channel: who, channel_url: `https://www.twitch.tv/${who}`, ...over.data },
  })
  const airing = (who: string, timestamp = start) => [{ channel_url: `https://www.twitch.tv/${who}`, timestamp } as LiveStream]
  const now = today * 1000
  const look = (events: WatcherEvent[], live: LiveStream[] | null, at = now) => {
    const { state, target, people } = describeChannel({ events }, live, at)
    return [state, target?.id ?? null, people.map(p => p.play?.id ?? null)]
  }

  it('says what became of a stream', () => {
    const live = on(1, 'a', 'live')
    expect(look([live], airing('A'))).toEqual(['live', 1, [1]])
    // On air again is another stream.
    expect(look([live], airing('a', start + 9000))).toEqual(['ended', null, [null]])
    expect(look([live], [])).toEqual(['ended', null, [null]])
    expect(look([live], [], now + 37 * 3_600_000)).toEqual(['lost', null, [null]])
    // Nobody knows: not over, still openable.
    expect(look([live], null)).toEqual(['started', 1, [1]])
    expect(look([on(1, 'a', 'live', { watcher_id: null })], [])).toEqual(['started', 1, [1]])
    expect(look([on(2, 'a', 'video'), live], [])).toEqual(['streamed', 2, [2]])
    expect(look([on(3, 'a', 'video', { data: { source: 'youtube' } })], [])).toEqual(['video', 3, [3]])
  })

  it('gives each channel its own copy, or none', () => {
    const events = [on(4, 'b', 'video'), on(3, 'c', 'live'), on(2, 'b', 'live'), on(1, 'a', 'live')]
    expect(look(events, [])).toEqual(['streamed', 4, [4, null, null]])
    expect(look(events, airing('a'))).toEqual(['live', 1, [4, null, 1]])
  })
})

describe('mergeFirst', () => {
  it('keeps the older pages, without the item that moved up', () => {
    const held = [item(ev(9)), item(ev(8)), item(ev(4)), item(ev(3))]
    const grown = item(ev(10), ev(4))
    const page = { items: [grown, held[0], held[1]], counts: { all: 0, titles: 0, channels: 0, watchers: {} }, more: true }
    expect(mergeFirst(page, held).map(i => i.id)).toEqual([10, 9, 8, 3])
    expect(mergeFirst({ ...page, more: false }, held).map(i => i.id)).toEqual([10, 9, 8])
  })
})

describe('summarize', () => {
  it('names the series, the episode range, and opens the first unread episode', () => {
    const group = { events: [
      ev(1, { data: { number: 6, lang: 'vf' } }),
      ev(2, { data: { number: 5, lang: 'vostfr' } }),
      ev(3, { data: { number: 5, lang: 'vf' } }),
      ev(4, { data: { number: 4, lang: 'vf' }, read_at: 10 }),
    ] }
    const s = summarize(group)
    expect(s.title).toBe('Frieren')
    expect(s.what).toBe('3 new episodes · S2 E4–E6')
    expect(s.target.data.number).toBe(5)
    expect(langsOf(group)).toEqual(['VF', 'VOSTFR'])
  })

  it('falls back to the subtitle for a whole-language finding', () => {
    const s = summarize({ events: [ev(1, { title: 'Frieren', subtitle: 'VF now available', data: { kind: 'title_lang', lang: 'vf' } })] })
    expect([s.title, s.what]).toEqual(['Frieren', 'VF now available'])
  })
})

describe('summarize, films', () => {
  it('does not call a film "S1 E1", though it carries an episode number', () => {
    const s = summarize({ events: [ev(1, { title: 'Dune', subtitle: 'Film · VF', data: { is_film: true, number: 1, season: 1, lang: 'vf', series_name: 'Dune' } })] })
    expect([s.title, s.what]).toEqual(['Dune', 'Film · VF'])
  })
})
