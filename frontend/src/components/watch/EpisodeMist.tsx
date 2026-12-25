import { useEffect, useRef, type RefObject } from 'react'
import { program } from '../music/timeline/gl'
import { mistRuns, type Box } from './mist'

const VS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`
// A narrow fog along one outline, lit by two soft lights going round behind it
// ("Lit fog", size Thin, speed B3). Drawn once per outline and blended.
// `r`: the outline, in px of the canvas, which starts `top0` px down the list. `cell`: above 0 for the small squares,
// which show the same fog as seen from further away and keep their face clear.
const FS = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float dpr, clock, cell, id, top0;
uniform vec4 r, clear;
out vec4 o;
const float TURN = 6.2831853, REACH = .2, STRENGTH = .62, SPEED = 3., DIM = .45;
const vec3 DEEP = vec3(.20, .07, .52), VIOLET = vec3(.46, .22, 1.), ORCHID = vec3(.80, .36, .98), LILAC = vec3(.86, .76, 1.);
vec3 hash(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return -1. + 2. * fract(sin(p) * 43758.5453);
}
// Gradient noise, about -1 to 1.
float g(vec3 p) {
  vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.);
  float n[8];
  for (int k = 0; k < 8; k++) { vec3 c = vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1); n[k] = dot(hash(i + c), f - c); }
  return 1.6 * mix(mix(mix(n[0], n[1], u.x), mix(n[2], n[3], u.x), u.y), mix(mix(n[4], n[5], u.x), mix(n[6], n[7], u.x), u.y), u.z);
}
float fbm(vec3 p) { return g(p) * .55 + g(p * 2.03 + vec3(5.2, 1.3, 8.)) * .27 + g(p * 4.11 + vec3(1.7, 9.2, 3.)) * .13 + g(p * 8.2 + 4.) * .05; }
float fbm2(vec3 p) { return g(p) * .68 + g(p * 2.03 + vec3(5.2, 1.3, 8.)) * .32; }
// Px outside a rounded box, negative inside.
float outside(vec2 p, vec4 b, float radius) {
  vec2 q = abs(p - b.xy - b.zw * .5) - b.zw * .5 + radius;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
}
// The point that far along the outline, clockwise from the top left.
vec2 spot(float l, float R) {
  float a = R * TURN * .25, h;
  vec2 A = r.xy + R, B = r.xy + r.zw - R, S = B - A;
  if (l < S.x) return vec2(A.x + l, A.y - R); l -= S.x;
  if (l < a) { h = l / R; return vec2(B.x, A.y) + R * vec2(sin(h), -cos(h)); } l -= a;
  if (l < S.y) return vec2(B.x + R, A.y + l); l -= S.y;
  if (l < a) { h = l / R; return B + R * vec2(cos(h), sin(h)); } l -= a;
  if (l < S.x) return vec2(B.x - l, B.y + R); l -= S.x;
  if (l < a) { h = l / R; return vec2(A.x, B.y) + R * vec2(-sin(h), cos(h)); } l -= a;
  if (l < S.y) return vec2(A.x - R, B.y - l); l -= S.y;
  h = l / R; return A + R * vec2(-cos(h), -sin(h));
}
void main() {
  vec2 p = vec2(gl_FragCoord.x / dpr, size.y - gl_FragCoord.y / dpr);
  bool small = cell > 0.;
  float R = small ? 4. : 10., d0 = outside(p, r, R), z = small ? cell : 1., d = d0 * z;
  if (small ? d0 > 9. || d0 < -2.5 : d0 > 26. || d0 < -34.) { o = vec4(0.); return; }
  float k = small ? .6 : clamp(min(r.z, r.w) * .5 / 58., .5, 1.);
  float t = clock * SPEED, T = t * .05;

  // The fog: slow noise bent by itself, thicker where light will catch it.
  vec2 q = ((p + vec2(0., top0)) * z + (small ? vec2(id * 61.7, id * 37.3) : vec2(0.))) / (80. * mix(.42, 1., REACH));
  vec2 w = vec2(fbm2(vec3(q * .8, T)), fbm2(vec3(q * .8 + 17., T * 1.1)));
  vec3 at = vec3(q + w * .62 + vec2(T * .5, -T * .3), T * 1.3);
  float m = .5 + .66 * fbm(at), up = .5 + .66 * fbm(at + vec3(-.11, -.15, 0.)), wide = .5 + .62 * g(vec3(q * .5 + 3., T * .8));
  float shade = (m - up) * 2.4;

  // The two lights.
  float L = 2. * (r.z + r.w - 4. * R) + TURN * R, wideness = small ? 21. : mix(56., 96., k), glow = 0.;
  for (float j = 0.; j < 2.; j++) {
    float a = fract(t / (small ? 10. : 21.) + j * .5 + id * .137 + .02 * sin(t * .31 + j * 2.));
    float e = length(p - spot(a * L, R)) * z;
    glow += exp(-pow(e / wideness, 2.)) + .35 / (1. + pow(e / (wideness * 1.3), 2.));
  }
  vec3 lamp = glow * mix(ORCHID, LILAC, .35);

  float deep = .62 + .75 * min(glow, 1.), hem = (.05 + .28 * m * wide) * (.5 + 1.1 * glow);
  float inward = mix(7., 29., smoothstep(.12, .95, m * .55 + wide * .5)) * k * deep * REACH, outward = mix(2., 7., m) * mix(.32, 1., REACH);
  float soft = 1.6 * mix(.4, 1., REACH), e = sqrt(d * d + soft * soft) - soft; // rounded where it peaks, so no line shows
  float along = d < 0. ? exp(-pow(e / inward, 1.05)) : exp(-pow(e / outward, 1.4));
  float a = along * smoothstep(0., .95, m + .18 * along), lit = smoothstep(0., 1., .38 + shade + .28 * (wide - .4));
  vec3 c = mix(DEEP * 1.5, mix(VIOLET, ORCHID, smoothstep(.4, .9, wide) * .8), smoothstep(0., .7, lit));
  c = mix(c, LILAC, smoothstep(.65, 1., lit) * .35) + lamp * (.30 + .75 * clamp(m + shade * .6, 0., 1.)); // the light catches the banks, not the gaps
  vec4 f = vec4(c * a + (mix(VIOLET, LILAC, .4) + lamp * .5) * exp(-pow((d + .3) / 1.1, 2.)) * hem, a * (.42 + .12 * min(glow, 1.)));

  if (small) { // a rim of light holds the fog together at this size, and stops at the face
    float lum = max(f.r, max(f.g, f.b));
    f.rgb = f.rgb * 1.35 + mix(VIOLET, f.rgb / max(lum, .05), .55 * smoothstep(0., .6, lum))
      * (exp(-max(d0, 0.) / (mix(1.2, 2.7, .6) * mix(.45, 1., REACH))) * mix(.16, .42, .6) + exp(-pow((d0 - .4) / .7, 2.)) * .17);
    f *= smoothstep(-1.6, .3, d0) * STRENGTH * STRENGTH;
  } else f *= smoothstep(-34., -24., d0) * mix(DIM, 1., smoothstep(-15., -7., d0)) * STRENGTH; // thinner behind the titles
  if (clear.z > 0.) f *= smoothstep(-6., 13., outside(p, clear, 12.)); // it parts behind the playing title

  // Colours stay colours, never white; the grain hides banding.
  float top = max(f.r, max(f.g, f.b));
  f.rgb *= (1. - exp(-1.5 * top)) / max(top, 1e-4) * 1.1;
  f.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.98, 78.23))) * 43758.5) - .5) / 200. * step(.004, top);
  o = vec4(clamp(f.rgb, 0., 1.), clamp(f.a, 0., .8));
}`
const UNIFORMS = ['size', 'dpr', 'clock', 'cell', 'id', 'top0', 'r', 'clear'] as const

/** Time between two drawings: slow light, smooth at this. */
const EVERY_MS = 1000 / 30
/** Px drawn above and below what shows: a fast scroll never outruns the mist. */
const SPARE = 96
/** Px round an outline the mist can reach. */
const RIM = 26

/**
 * Purple mist round the episodes with AI frames saved on disk, those marked
 * `data-mist` in *list* (docs/SPEC-improved-downloads.md, D8). It scrolls with
 * the rows, behind them, and draws nothing while there are none or they are
 * hidden. *squares*: the folded strip, where each has its own; in the open
 * list, neighbours share one.
 */
export default function EpisodeMist({ list, squares = false }: { list: RefObject<HTMLElement | null>; squares?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const wake = useRef(() => {})
  // The rows may have changed with any render.
  useEffect(() => { wake.current() })

  useEffect(() => {
    const box = list.current
    if (!box) return
    // A canvas of its own each time: its context is given back on leaving.
    const canvas = document.createElement('canvas')
    canvas.className = 'absolute left-0'
    canvas.style.display = 'none'
    let gl: WebGL2RenderingContext | null = null
    let at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> | null = null
    const init = () => {
      if (!gl) return
      const p = program(gl, VS, FS)
      gl.useProgram(p)
      gl.enable(gl.SCISSOR_TEST)
      gl.enable(gl.BLEND)
      // Neighbours add up without burning out.
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      at = Object.fromEntries(UNIFORMS.map(n => [n, gl!.getUniformLocation(p, n)])) as typeof at
    }
    const lost = (e: Event) => { e.preventDefault(); at = null }
    const restored = () => { init(); wake.current() }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    host.current!.append(canvas)

    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let raf = 0, last = 0, clock = 4, onScreen = false, scrolled = -1
    const frame = (now: number) => {
      raf = 0
      if (now - last < EVERY_MS - 2 && box.scrollTop === scrolled && !still.matches) { raf = requestAnimationFrame(frame); return }
      const marks = onScreen && !box.closest('[inert]') ? [...box.querySelectorAll<HTMLElement>('[data-mist]')] : []
      canvas.style.display = marks.length ? '' : 'none'
      if (!marks.length) { last = 0; return } // until the next render, or it shows again
      if (!still.matches) raf = requestAnimationFrame(frame)
      if (last && !still.matches) clock += Math.min(0.1, (now - last) / 1000)
      last = now
      scrolled = box.scrollTop

      const o = box.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1)
      const x0 = o.left + box.clientLeft, y0 = o.top + box.clientTop - scrolled
      // What shows and a little more, inside the content so no scroll bar grows.
      const top = Math.max(0, scrolled - SPARE), w = box.clientWidth
      const h = Math.min(box.scrollHeight, scrolled + box.clientHeight + SPARE) - top
      const boxes = marks.flatMap((el): Box[] => {
        const fold = el.closest('[data-fold]')
        if (fold?.closest('[inert]')) return []
        const b = el.getBoundingClientRect(), end = Math.min(b.bottom, fold?.getBoundingClientRect().bottom ?? Infinity)
        return end > b.top ? [[b.left - x0, b.top - y0 - top, b.width, end - b.top]] : []
      })
      const shapes = squares ? boxes : mistRuns(boxes)
      const name = squares ? null : box.querySelector('[data-mist] [data-mist-clear]')
      let clear = [0, 0, 0, 0]
      if (name) {
        const text = document.createRange()
        text.selectNodeContents(name)
        const a = text.getBoundingClientRect(), b = name.getBoundingClientRect()
        clear = [a.left - x0 - 4, a.top - y0 - top - 3, Math.min(a.width, b.width) + 8, a.height + 6]
      }

      if (!gl) { // made with the first mist: a page may only hold so many
        gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false })
        init()
      }
      if (!gl || !at) return
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
        canvas.style.width = `${w}px`
        canvas.style.height = `${h}px`
      }
      canvas.style.top = `${top}px`
      gl.viewport(0, 0, pw, ph)
      gl.scissor(0, 0, pw, ph)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(at.size, w, h)
      gl.uniform1f(at.dpr, dpr)
      gl.uniform1f(at.clock, clock)
      gl.uniform1f(at.top0, top)
      gl.uniform1f(at.cell, squares ? 2.5 : 0)
      gl.uniform4fv(at.clear, clear)
      const rim = squares ? 9 : RIM
      shapes.forEach(([x, y, bw, bh], i) => {
        if (y + bh < -rim || y > h + rim) return
        gl!.uniform1f(at!.id, i)
        gl!.uniform4f(at!.r, x, y, bw, bh)
        gl!.scissor(Math.floor((x - rim) * dpr), Math.floor((h - y - bh - rim) * dpr), Math.ceil((bw + 2 * rim) * dpr), Math.ceil((bh + 2 * rim) * dpr))
        gl!.drawArrays(gl!.TRIANGLES, 0, 3)
      })
    }
    wake.current = () => { if (!raf) raf = requestAnimationFrame(frame) }
    // Hidden, off screen or in another tab of the page: nothing is drawn.
    const seen = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; wake.current() })
    seen.observe(box)
    const onScroll = () => wake.current()
    const sized = new ResizeObserver(onScroll)
    sized.observe(box)
    box.addEventListener('scroll', onScroll, { passive: true })
    still.addEventListener('change', onScroll)
    return () => {
      wake.current = () => {}
      cancelAnimationFrame(raf)
      seen.disconnect()
      sized.disconnect()
      box.removeEventListener('scroll', onScroll)
      still.removeEventListener('change', onScroll)
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
    }
  }, [list, squares])

  return <div ref={host} aria-hidden="true" className="absolute inset-x-0 top-0 h-0 -z-1 pointer-events-none" />
}
