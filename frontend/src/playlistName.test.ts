import { describe, expect, it } from 'vitest'
import { nameError } from './playlistName'

describe('nameError', () => {
  it('asks for a name when blank', () => {
    expect(nameError('', [])).toBe('Give it a name')
    expect(nameError('   ', ['a'])).toBe('Give it a name')
  })
  it('flags a taken name, ignoring case and outer spaces', () => {
    expect(nameError(' road trip ', ['Road Trip'])).toBe('A playlist called "road trip" already exists')
  })
  it('accepts a free name', () => {
    expect(nameError('Chill', ['Road Trip'])).toBe('')
  })
})
