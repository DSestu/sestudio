import { expect, it } from 'vitest'
import { mistRuns } from './mist'

it('puts one mist round rows that touch, and another past a plain row', () => {
  expect(mistRuns([[8, 0, 200, 40], [8, 42, 200, 40], [8, 126, 200, 40]])).toEqual([[8, 0, 200, 82], [8, 126, 200, 40]])
})
