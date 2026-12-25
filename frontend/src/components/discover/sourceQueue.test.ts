import { beforeEach, expect, it, vi } from 'vitest'

const replies: { title: string; reply: (silent?: boolean, waiting?: boolean) => void }[] = []
vi.mock('../../api', () => ({
  checkSources: (title: string) => new Promise(resolve => {
    const site = [{ id: 's', name: 'S' }]
    replies.push({ title, reply: (silent, waiting) => resolve({ found: [], silent: silent ? site : [], waiting: waiting ? site : [], checked: 1 }) })
  }),
}))
const { askSources, knownSources } = await import('./sourceQueue')
const settle = () => new Promise(r => setTimeout(r))

beforeEach(async () => {
  for (const r of replies) r.reply()
  await settle()
  replies.length = 0
})

it('asks four at a time and never asks what was dropped', async () => {
  const drops = ['a', 'b', 'c', 'd', 'e', 'f'].map(title => askSources({ title, year: 0, film: true, done: () => true }))
  expect(replies.map(r => r.title)).toEqual(['a', 'b', 'c', 'd'])
  expect(drops[4]()).toBe(true) // e scrolled away
  expect(drops[0]()).toBe(false) // a is already being asked
  replies[1].reply()
  await settle()
  expect(replies.map(r => r.title)).toEqual(['a', 'b', 'c', 'd', 'f'])
})

it('remembers an answer, unless a source stayed silent', async () => {
  askSources({ title: 'full', year: 1999, film: true, done: () => true })
  askSources({ title: 'part', year: 1999, film: true, done: () => true })
  replies[0].reply()
  replies[1].reply(true)
  await settle()
  expect(knownSources({ title: 'full', year: 1999, film: true })).toBeDefined()
  expect(knownSources({ title: 'full', year: 1999, film: false })).toBeUndefined()
  expect(knownSources({ title: 'part', year: 1999, film: true })).toBeUndefined()
})

it('asks again while a source is waiting for its turn, unless dropped or unwanted', async () => {
  vi.useFakeTimers()
  const settled = () => vi.advanceTimersByTimeAsync(0)
  const done = vi.fn(() => true)
  const title = { title: 'turn', year: 1999, film: true }
  askSources({ ...title, done })
  const drop = askSources({ ...title, title: 'gone', done: () => true })
  askSources({ ...title, title: 'unwanted', done: () => false })
  for (const r of replies.splice(0)) r.reply(false, true)
  await settled()
  expect(done).toHaveBeenCalledTimes(1) // what the other sources said
  expect(knownSources(title)).toBeUndefined()
  expect(drop()).toBe(true)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(replies.map(r => r.title)).toEqual(['turn'])
  replies[0].reply()
  await settled()
  expect(done).toHaveBeenCalledTimes(2)
  expect(knownSources(title)).toBeDefined()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(replies).toHaveLength(1)
  vi.useRealTimers()
})
