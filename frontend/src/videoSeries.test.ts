import { describe, expect, it } from 'vitest'
import type { VideoInfo } from './api'
import { seriesPart, seriesParts } from './videoSeries'

const v = (title: string) => ({ title, page_url: title } as VideoInfo)

describe('seriesPart', () => {
  it('reads the part number and keys the rest of the title', () => {
    const a = seriesPart('VOD - Laink et Terracid // GTA VI [6/10]')
    const b = seriesPart('VOD - Laink et Terracid // GTA VI [7/10]')
    expect(a?.n).toBe(6)
    expect(a?.key).toBe(b?.key)
    expect(seriesPart('QUADRILLION CARROTS #1')?.n).toBe(1)
    expect(seriesPart('Zelda Partie 12')?.n).toBe(12)
    expect(seriesPart('Elden Ring Ep. 3 : le boss')?.n).toBe(3)
    expect(seriesPart('Shred a Billion')).toBeNull()
  })
})

describe('seriesParts', () => {
  it('finds the next part and the earlier ones, nearest first', () => {
    const list = ['GTA VI [5/10]', 'GTA VI [7/10]', 'Rayman', 'GTA VI [4/10]', 'GTA 5 [7/10]'].map(v)
    const { next, earlier } = seriesParts('GTA VI [6/10]', list)
    expect(next?.title).toBe('GTA VI [7/10]')
    expect(earlier.map(e => e.title)).toEqual(['GTA VI [5/10]', 'GTA VI [4/10]'])
  })
})
