import { describe, expect, it } from 'vitest'
import type { WatcherEvent } from './api'
import { category, groupByDay, langsOf, summarize } from './activityGroups'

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

describe('groupByDay', () => {
  it('folds one title into one row per day and keeps channel videos apart', () => {
    const days = groupByDay([
      ev(1, { data: { number: 6, lang: 'vf' } }),
      ev(2, { data: { number: 5, lang: 'vf' } }),
      ev(3, { watcher_kind: 'channel', data: { page_url: undefined } }),
      ev(4, { watcher_kind: 'channel', data: { page_url: undefined } }),
      ev(5, { created_at: yesterday, data: { number: 4, lang: 'vostfr' } }),
    ], NOW)
    expect(days.map(d => [d.label, d.groups.map(g => g.events.map(e => e.id))])).toEqual([
      ['Today', [[1, 2], [3], [4]]],
      ['Yesterday', [[5]]],
    ])
  })
})

describe('summarize', () => {
  it('names the series, the episode range, and opens the first unread episode', () => {
    const group = { key: 'g', events: [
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
    const s = summarize({ key: 'g', events: [ev(1, { title: 'Frieren', subtitle: 'VF now available', data: { kind: 'title_lang', lang: 'vf' } })] })
    expect([s.title, s.what]).toEqual(['Frieren', 'VF now available'])
  })
})

describe('summarize, films', () => {
  it('does not call a film "S1 E1", though it carries an episode number', () => {
    const s = summarize({ key: 'g', events: [ev(1, { title: 'Dune', subtitle: 'Film · VF', data: { is_film: true, number: 1, season: 1, lang: 'vf', series_name: 'Dune' } })] })
    expect([s.title, s.what]).toEqual(['Dune', 'Film · VF'])
  })
})

describe('category', () => {
  it('sorts findings into the filter chips', () => {
    expect(category(ev(1, { watcher_kind: 'channel' }))).toBe('channels')
    expect(category(ev(2, { data: { is_film: true } }))).toBe('films')
    expect(category(ev(3, { watcher_kind: 'saved_search' }))).toBe('searches')
    expect(category(ev(4))).toBe('episodes')
  })
})
