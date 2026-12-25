import { beforeEach, expect, it, vi } from 'vitest'

const replies: { title: string; reply: (silent?: boolean) => void }[] = []
vi.mock('../../api', () => ({
  checkSources: (title: string) => new Promise(resolve => {
    replies.push({ title, reply: silent => resolve({ found: [], silent: silent ? [{ id: 's', name: 'S' }] : [], checked: 1 }) })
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
  const drops = ['a', 'b', 'c', 'd', 'e', 'f'].map(title => askSources({ title, year: 0, film: true, done: () => {} }))
  expect(replies.map(r => r.title)).toEqual(['a', 'b', 'c', 'd'])
  expect(drops[4]()).toBe(true) // e scrolled away
  expect(drops[0]()).toBe(false) // a is already being asked
  replies[1].reply()
  await settle()
  expect(replies.map(r => r.title)).toEqual(['a', 'b', 'c', 'd', 'f'])
})

it('remembers an answer, unless a source stayed silent', async () => {
  askSources({ title: 'full', year: 1999, film: true, done: () => {} })
  askSources({ title: 'part', year: 1999, film: true, done: () => {} })
  replies[0].reply()
  replies[1].reply(true)
  await settle()
  expect(knownSources({ title: 'full', year: 1999, film: true })).toBeDefined()
  expect(knownSources({ title: 'full', year: 1999, film: false })).toBeUndefined()
  expect(knownSources({ title: 'part', year: 1999, film: true })).toBeUndefined()
})
