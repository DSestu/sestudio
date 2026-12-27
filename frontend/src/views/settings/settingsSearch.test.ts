import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import { matchScore, searchWords, textOf, wordRanges } from './settingsSearch'

const warp = { category: 'Sources & search', label: 'Reach sources through WARP', keywords: 'vpn proxy', help: 'For when no source plays' }
const score = (q: string, row = warp) => matchScore(searchWords(q), row)

describe('matchScore', () => {
  it('ranks the page name, then the label, then other words, then the help', () => {
    expect(score('search')).toBeGreaterThan(score('reach'))
    expect(score('reach')).toBeGreaterThan(score('vpn'))
    expect(score('vpn')).toBeGreaterThan(score('plays'))
    expect(score('plays')).toBeGreaterThan(0)
  })

  it('needs every word, in any field and any case', () => {
    expect(score('WARP vpn')).toBeGreaterThan(0)
    expect(score('warp subtitles')).toBe(0)
  })

  it('matches the start of a word only', () => {
    expect(score('sour')).toBeGreaterThan(0)
    expect(score('ources')).toBe(0)
  })

  it('takes punctuation as typed, not as a pattern', () => {
    expect(score('.*')).toBe(0)
    expect(score('(')).toBe(0)
  })
})

it('marks the words where they are', () => {
  expect(wordRanges('AI dubbing, then dubbed', ['dub'])).toEqual([[3, 6], [17, 20]])
  expect(wordRanges('Éteindre', ['ete'])).toEqual([[0, 3]])
})

it('reads the text inside elements', () => {
  expect(textOf(['Saved on ', createElement('b', { key: 1 }, 'This PC'), null, 3])).toBe('Saved on This PC3')
})
