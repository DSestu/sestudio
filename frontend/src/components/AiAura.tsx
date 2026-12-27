import { useEffect, useRef } from 'react'
import { Envelope, SETTLED, smooth, STEPS, type Lit, type Place } from '../aiAura'
import { program } from './music/timeline/gl'

const VS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`
// The ring is drawn left to right on the top and bottom edges at once, and the
// steady glow opens behind its tip as it passes: two wide bands of light with no
// edges, winding slowly along the frame and fading as they rise from it.
// `d`: px outside the frame.
const FS = `#version 300 es
precision highp float;
uniform vec2 size; uniform vec4 frame; uniform float radius, dpr, time, age, strength, reach; uniform sampler2D ring;
out vec4 o;
const vec3 VIOLET = vec3(.36, .11, 1.), PINK = vec3(.95, .07, .32);
const float TURN = 6.2831853;
float outside(vec2 p) {
  vec2 q = abs(p - frame.xy - frame.zw * .5) - frame.zw * .5 + radius;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
}
float along(vec2 p) {
  vec2 half_ = frame.zw * .5, v = p - frame.xy - half_;
  v *= 1. / max(max(abs(v.x) / half_.x, abs(v.y) / half_.y), 1e-4);
  vec2 a = v + half_;
  float round_ = 2. * (frame.z + frame.w);
  float s = abs(v.y) / half_.y >= abs(v.x) / half_.x
    ? (v.y < 0. ? a.x : 2. * frame.z + frame.w - a.x) : (v.x > 0. ? frame.z + a.y : round_ - a.y);
  return s / round_;
}
// The same, 0 to a full turn, but with the corners as arcs: the bands go round
// them instead of breaking. px: the length of the whole turn.
float wound(vec2 p, out float px) {
  float r = min(36., min(frame.z, frame.w) * .35), arc = r * TURN * .25;
  vec2 a = frame.xy + r, b = frame.xy + frame.zw - r, q = clamp(p, a, b), v = p - q, s = b - a;
  px = 2. * (s.x + s.y) + 4. * arc;
  float l = v.x == 0. ? (v.y < 0. ? q.x - a.x : s.x + s.y + 2. * arc + b.x - q.x)
    : v.y == 0. ? (v.x > 0. ? s.x + arc + q.y - a.y : 2. * s.x + s.y + 3. * arc + b.y - q.y)
    : v.x > 0. ? (v.y < 0. ? s.x + r * atan(v.x, -v.y) : s.x + arc + s.y + r * atan(v.y, v.x))
    : v.y > 0. ? 2. * s.x + s.y + 2. * arc + r * atan(-v.x, v.y) : 2. * (s.x + s.y) + 3. * arc + r * atan(-v.y, -v.x);
  return l / px * TURN;
}
vec3 at(float s, float row) { vec3 c = texture(ring, vec2(s, row)).rgb; return c * c; }
void main() {
  vec2 p = vec2(gl_FragCoord.x / dpr, size.y - gl_FragCoord.y / dpr);
  float d = outside(p);
  if (d < 0.) { o = vec4(0.); return; }
  float s = along(p), u = clamp((p.x - frame.x) / frame.z, 0., 1.);
  vec3 ai = mix(VIOLET, PINK, u), c = mix(at(s, .25), at(s, .75), smoothstep(0., 9., d));
  float lum = dot(c, vec3(.25, .55, .2));

  float g = age - u * .75;
  float melt = smoothstep(.35, 1.5, g), away = mix(3.2, 9., melt), width = mix(.85, 11., melt);
  float amount = smoothstep(0., .06, g) * (1. - smoothstep(.45, 1.5, g));
  float own = smoothstep(.4, 1.2, g), wash = smoothstep(.15, 1.35, g), grown = mix(.15, 1., smoothstep(.1, 1.5, g)), open = reach * grown;
  float tip = (g > 0. ? exp(-g * 13.) : exp(g * 38.)) * (1. - smoothstep(.75, .95, age));

  // The steady glow, only ever in the picture's own colours.
  float px, a = wound(p, px);
  float glow = .5 / (1. + pow(d / (17. * open), 1.7));
  for (float i = 0.; i < 2.; i++) {
    float way = 1. - 2. * i, z = i * 2.3 + .5;
// How many waves of a length fit the turn, so that each meets itself.
#define WAVE(l) a * floor(px / (l * reach) + .5)
    float lift = .5 + .25 * sin(WAVE(560.) + time * .23 + z * 1.7) + .16 * sin(WAVE(300.) - time * .31 + z * 2.9) + .09 * sin(WAVE(176.) + time * .39 + z * 4.3);
    float tall = .5 + .5 * sin(WAVE(420.) + i * 2.4 + time * .22 * way);
    float x = d - reach * mix(.5, 1., grown) * (7. + i * 7. + 28. * lift), low = reach * 8., high = max(x, 0.) / (open * mix(13., 34., tall));
    // One smooth hump: short below its brightest point, long above it.
    glow += (x < 0. ? exp(-x * x / (2. * low * low)) : 1. / (1. + high * high * 1.6 + high * .25))
      * mix(.72, .46, tall) * (.62 + .42 * sin(WAVE(680.) - time * .2 * way + i * 3.)) * (1. - .2 * i);
  }
  vec3 light = c * 1.75 * glow * pow(1. - smoothstep(.1, 1., d / (92. * open)), 1.2) * wash;
  // The ring, from violet to the picture's own colours as it melts.
  float line = exp(-pow((d - away) / width, 2.)), halo = exp(-abs(d - away) / (3.4 + width)) * .26;
  light += mix(ai * (1.25 + .8 * lum), c * 1.7 + ai * .25, own)
    * (line * mix(1., .5, smoothstep(1., 10., width)) + halo) * amount;
  light += mix(ai, vec3(1., .8, 1.), .45) * tip * (exp(-pow((d - 3.2) / 1.3, 2.)) * 1.6 + exp(-abs(d - 3.2) / 7.) * .55);
  light *= strength;

  // Strong colours stay colours instead of burning to white; the grain hides banding.
  float most = max(light.r, max(light.g, light.b));
  light = sqrt(light * (1. - exp(-1.35 * most)) / max(most, 1e-4));
  float grain = (fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5) - .5) / 170.;
  light = clamp(light + grain * step(.004, most), 0., 1.);
  o = vec4(light, max(light.r, max(light.g, light.b)));
}`
const UNIFORMS = ['size', 'frame', 'radius', 'dpr', 'time', 'age', 'strength', 'reach'] as const

/** The steady light moves slowly: this often is smooth. */
const STEADY_MS = 1000 / 30

/**
 * Light around a frame while AI frames are on it. Draws nothing, and costs
 * nothing, while they are not.
 */
export default function AiAura({ lit, place, colours, className = '' }: {
  lit: Lit
  /** Measured before each drawing; null while there is no frame to light. */
  place: () => Place | null
  /** The colour at each step round the frame, *time* seconds in; null to keep the last. */
  colours: (time: number) => Float32Array | null
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const live = useRef({ lit, place, colours })
  const wake = useRef(() => {})
  useEffect(() => {
    live.current = { lit, place, colours }
    wake.current()
  })

  useEffect(() => {
    // A canvas of its own each time: its context is given back on leaving.
    const canvas = document.createElement('canvas')
    canvas.className = 'absolute'
    canvas.style.display = 'none'
    let gl: WebGL2RenderingContext | null = null
    let at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> | null = null
    const init = () => {
      if (!gl) return
      const p = program(gl, VS, FS)
      gl.useProgram(p)
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
      for (const [name, value] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ]) gl.texParameteri(gl.TEXTURE_2D, name, value)
      gl.enable(gl.SCISSOR_TEST)
      at = Object.fromEntries(UNIFORMS.map(n => [n, gl!.getUniformLocation(p, n)])) as typeof at
    }
    const lost = (e: Event) => { e.preventDefault(); at = null }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', init)
    host.current!.append(canvas)

    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const envelope = new Envelope(live.current.lit.on)
    const bytes = new Uint8Array(STEPS * 2 * 4).fill(255)
    let ring: Float32Array | null = null
    let raf = 0, last = 0, drawn = 0, time = 0, was = ''
    const frame = (now: number) => {
      const { lit, place, colours } = live.current
      // Too early for another drawing of the steady light.
      const steady = lit.on && envelope.age > SETTLED
      if (steady && now - drawn < STEADY_MS - 2) { raf = requestAnimationFrame(frame); return }
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60
      last = now
      envelope.step(dt, lit)
      if (!envelope.strength) { // out: stop until something changes
        canvas.style.display = 'none'
        raf = last = 0
        was = ''
        return
      }
      raf = requestAnimationFrame(frame)
      const to = place()
      canvas.style.display = to && to.w > 0 && to.h > 0 ? '' : 'none'
      if (canvas.style.display) return
      if (!gl) { // made on the first light: a page may only hold so many
        gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false })
        init()
      }
      if (!gl || !at) return
      const moving = !envelope.rests(lit) && !still.matches
      if (moving) time += dt
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      // Reduced motion: the steady light at once, no ring.
      const age = still.matches ? 60 : envelope.age
      const key = [to!.left, to!.top, to!.w, to!.h, dpr, to!.frame.w, to!.frame.h, envelope.strength].join()
      if (!moving && key === was) return
      const next = moving || !ring ? colours(time) : null
      if (next) {
        // Follows the picture over about a sixth of a second.
        const mix = ring ? 1 - Math.exp(-dt / 0.165) : 1
        const from = ring ?? next
        ring = next.map((v, i) => from[i] + (v - from[i]) * mix)
        for (const [row, radius] of [[0, 2], [1, 11]]) {
          const soft = smooth(ring, radius)
          for (let i = 0; i < STEPS; i++) {
            for (let c = 0; c < 3; c++) bytes[(row * STEPS + i) * 4 + c] = Math.round(255 * Math.sqrt(Math.min(1, soft[i * 3 + c])))
          }
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, STEPS, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
      }
      const { left, top, w, h, frame: f, reach } = to!
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr)
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph }
      Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` })
      gl.viewport(0, 0, pw, ph)
      gl.uniform2f(at.size, w, h)
      gl.uniform4f(at.frame, f.x, f.y, f.w, f.h)
      gl.uniform1f(at.radius, f.radius)
      gl.uniform1f(at.dpr, dpr)
      gl.uniform1f(at.time, time)
      gl.uniform1f(at.age, age)
      gl.uniform1f(at.strength, envelope.strength)
      gl.uniform1f(at.reach, reach)
      // Only the four sides: nothing inside the frame, past its rounded corners, is ever drawn.
      gl.scissor(0, 0, pw, ph)
      gl.clear(gl.COLOR_BUFFER_BIT)
      const x0 = Math.ceil((f.x + f.radius) * dpr), x1 = Math.floor((f.x + f.w - f.radius) * dpr)
      const y0 = Math.ceil((h - f.y - f.h + f.radius) * dpr), y1 = Math.floor((h - f.y - f.radius) * dpr)
      for (const [x, y, sw, sh] of [[0, 0, pw, y0], [0, y1, pw, ph - y1], [0, y0, x0, y1 - y0], [x1, y0, pw - x1, y1 - y0]]) {
        if (sw <= 0 || sh <= 0) continue
        gl.scissor(x, y, sw, sh)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      drawn = now
      was = key
    }
    wake.current = () => { if (!raf && live.current.lit.on) raf = requestAnimationFrame(frame) }
    wake.current()
    return () => {
      wake.current = () => {}
      cancelAnimationFrame(raf)
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', init)
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
    }
  }, [])

  return <div ref={host} aria-hidden="true" className={`pointer-events-none ${className}`} />
}
