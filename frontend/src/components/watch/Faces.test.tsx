import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import Faces from './Faces'

const faces = [
  { id: 'picture', name: 'Picture', picked: '1080p', content: 'the picture' },
  { id: 'sound', name: 'Sound', picked: 'French', content: 'the sound' },
] as const

describe('Faces', () => {
  it('opens on the first page, the second out of reach', () => {
    const html = renderToStaticMarkup(<Faces faces={faces} idPrefix="p" />)
    expect(html).toMatch(/id="p-tab-picture"[^>]*aria-selected="true"/)
    expect(html).toMatch(/<div role="tabpanel" id="p-face-picture"/)
    expect(html).toMatch(/<div inert="" role="tabpanel" id="p-face-sound"/)
    expect(html).toContain('--pill-l:0;--pill-r:1')
  })

  it('builds both pages at once only where they share one height', () => {
    expect(renderToStaticMarkup(<Faces faces={faces} idPrefix="p" />)).toContain('the sound')
    expect(renderToStaticMarkup(<Faces faces={faces} idPrefix="p" column />)).not.toContain('the sound')
  })
})
