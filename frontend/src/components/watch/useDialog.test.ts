import { expect, test } from 'vitest'
import { wrapTo } from './useDialog'

test('Tab wraps only at the ends', () => {
  expect(wrapTo(2, 3, false)).toBe(0)
  expect(wrapTo(0, 3, true)).toBe(2)
  expect(wrapTo(1, 3, false)).toBeNull()
  expect(wrapTo(1, 3, true)).toBeNull()
})

test('from the box itself, Tab goes to the first or the last', () => {
  expect(wrapTo(-1, 3, false)).toBe(0)
  expect(wrapTo(-1, 3, true)).toBe(2)
})
