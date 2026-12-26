import { useEffect, useRef } from 'react'
import { pour, WINDOW, type Poured } from '../../aiHill'
import { marks } from '../../aiPhrases'
import type { VoicesState } from '../../api'
import type { BrowserPlayerControls } from '../../browserPlayerControls'
import { strip } from '../../strip'

/** Phrases the shader takes: people say fewer in the window. */
const MAX = 32

// Each mark is (left, right, drawn, held), the last two as parts of its length.
const FS = `#version 300 es
precision highp float;
uniform vec2 size; uniform float dpr, thick; uniform vec4 marks[${MAX}]; out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy / dpr;
  vec3 pink = vec3(0.851, 0.275, 0.937);
  vec4 fill = vec4(mix(vec3(0.486, 0.227, 0.929), vec3(0.859, 0.153, 0.467), p.x / size.x), 1.0);
  o = vec4(0.0);
  for (int i = 0; i < ${MAX}; i++) {
    vec4 m = marks[i];
    if (m.y <= m.x) continue;
    vec2 half_ = vec2(m.y - m.x, thick) * 0.5;
    float r = min(half_.x, half_.y);
    vec2 q = abs(p - vec2(m.x + half_.x, size.y * 0.5)) - half_ + r;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; // px outside
    float inside = clamp(0.5 - d * dpr, 0.0, 1.0);
    if (inside <= 0.0) continue;
    float drawn = m.z >= 1.0 ? 1.0 : clamp((mix(m.x, m.y, m.z) - p.x) * dpr + 0.5, 0.0, 1.0);
    float held = m.w >= 1.0 ? 1.0 : clamp((mix(m.x, m.y, m.w) - p.x) * dpr + 0.5, 0.0, 1.0);
    float line = clamp((0.7 - abs(d + 0.7)) * dpr + 0.5, 0.0, 1.0);
    vec4 made = mix(vec4(pink, 1.0) * 0.13, vec4(pink, 1.0), line);
    o = mix(mix(vec4(0.89, 0.91, 0.93, 1.0) * 0.26, made, drawn), fill, held) * inside;
  }
}`

function draw2d(ctx: CanvasRenderingContext2D, w: number, h: number, thick: number, data: Float32Array) {
  const fill = ctx.createLinearGradient(0, 0, w, 0)
  fill.addColorStop(0, '#7c3aed')
  fill.addColorStop(1, '#db2777')
  const y = (h - thick) / 2
  for (let i = 0; i < data.length; i += 4) {
    const [a, b, drawn, held] = data.subarray(i, i + 4), long = b - a
    if (long <= 0) continue
    const pill = (inset: number) => {
      ctx.beginPath()
      ctx.roundRect(a + inset, y + inset, Math.max(0, long - 2 * inset), thick - 2 * inset, Math.min(thick, long) / 2 - inset)
    }
    const upTo = (from: number, to: number, paint: () => void) => {
      if (to <= from) return
      ctx.save()
      ctx.beginPath()
      ctx.rect(a + long * from, 0, long * (to - from), h)
      ctx.clip()
      paint()
      ctx.restore()
    }
    upTo(drawn, 1, () => { pill(0); ctx.fillStyle = 'rgb(227 232 237 / 0.26)'; ctx.fill() })
    upTo(held, drawn, () => {
      pill(0.7)
      ctx.fillStyle = 'rgb(217 70 239 / 0.13)'
      ctx.fill()
      ctx.lineWidth = 1.4
      ctx.strokeStyle = '#d946ef'
      ctx.stroke()
    })
    upTo(0, held, () => { pill(0); ctx.fillStyle = fill; ctx.fill() })
  }
}

/** A lane of the Playback panel's buffer: a mark for each phrase said in the
 *  next 30 s, coloured as its voices or its subtitle are made and loaded. */
export default function AiPhrases({ lane, state, asked, controls }: {
  lane: 'dub' | 'sub'
  state: VoicesState | null
  /** Whether this is asked of AI: else its phrases stay grey. */
  asked: boolean
  controls: BrowserPlayerControls
}) {
  const box = useRef<HTMLDivElement>(null)
  const said = useRef({ state, asked, controls, at: 0 })
  useEffect(() => {
    // *starts* counts from where the state was heard.
    const at = said.current.state === state && said.current.at ? said.current.at : controls.position()
    said.current = { state, asked, controls, at }
  }, [state, asked, controls])

  useEffect(() => {
    const thick = lane === 'dub' ? 14 : 5
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let shown: Poured[] | null = null
    return strip(box.current!, FS, ['marks', 'thick'], (w, h, dt) => {
      const { state, asked, controls, at } = said.current
      const position = controls.position()
      const ready = asked && state?.until != null && state.starts != null
        ? { from: state.starts > 1 ? at + state.starts : 0, until: state.until } : null
      const to = marks(state?.speech, lane, state?.plain ? -Infinity : position + controls.bufferedAhead(), ready)
      shown = !shown || still.matches ? to : pour(shown, to, dt)
      const px = (s: number) => ((s - position) / WINDOW) * w
      const data = new Float32Array(MAX * 4)
      shown.filter(p => p.end > position && p.start < position + WINDOW).slice(0, MAX).forEach((p, i) => {
        // Long marks go no further than they are seen: a shader's floats are short.
        const a = Math.max(-1000, px(p.start)), b = Math.min(w + 1000, px(p.end))
        const part = (x: number) => (px(p.start + (p.end - p.start) * x) - a) / (b - a)
        data.set([a, Math.max(b - 2, a + 5), p.drawn >= 1 ? 1 : part(p.drawn), p.held >= 1 ? 1 : part(p.held)], i * 4)
      })
      return {
        key: String(data.map((v, i) => Math.round(v * (i % 4 < 2 ? 20 : 200)))),
        gl: (gl, at) => { gl.uniform4fv(at.marks, data); gl.uniform1f(at.thick, thick) },
        flat: ctx => draw2d(ctx, w, h, thick, data),
      }
    })
  }, [lane])

  return <div ref={box} aria-hidden="true" className="absolute inset-0" />
}
