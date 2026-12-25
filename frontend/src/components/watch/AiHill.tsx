import { useEffect, useRef } from 'react'
import { pour, targets, WINDOW, type Poured } from '../../aiHill'
import type { AiPiece } from '../../api'
import type { BrowserPlayerControls } from '../../browserPlayerControls'
import { program } from '../music/timeline/gl'

/** Pieces the shader takes: the window's, the one before it and one coming in. */
const MAX = 8

const VS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`
// Each piece is (left, outline's right, fill's right) in CSS px. Smoothed edges
// of pieces side by side cancel out, so they make one flat hill.
const FS = `#version 300 es
precision highp float;
uniform vec2 size; uniform float dpr; uniform vec3 pieces[${MAX}]; out vec4 o;
float edge(float d) { float r = size.x * 0.048; return smoothstep(-r, r, d); }
vec2 hill(float x) {
  vec2 h = vec2(0.0);
  for (int i = 0; i < ${MAX}; i++) h += edge(x - pieces[i].x) - vec2(edge(x - pieces[i].y), edge(x - pieces[i].z));
  return h;
}
void main() {
  vec2 p = gl_FragCoord.xy / dpr;
  float top = size.y - 1.5;
  vec2 h = hill(p.x), slope = (hill(p.x + 0.5) - h) * 2.0 * top;
  vec2 d = (h * top - p.y) / sqrt(1.0 + slope * slope); // px below each curve
  vec2 on = smoothstep(0.01, 0.06, h);
  vec2 inside = clamp(d * dpr + 0.5, 0.0, 1.0) * on;
  float line = clamp((0.7 - abs(d.x - 0.7)) * dpr + 0.5, 0.0, 1.0) * on.x;
  vec3 pink = vec3(0.851, 0.275, 0.937);
  o = vec4(pink, 1.0) * inside.x * 0.13;
  o = mix(o, vec4(mix(vec3(0.486, 0.227, 0.929), vec3(0.859, 0.153, 0.467), p.x / size.x), 1.0), inside.y);
  o = mix(o, vec4(pink, 1.0), line * (1.0 - 0.6 * inside.y));
}`

/** The shader's hill without WebGL (a browser with no GPU), on a 2D canvas. */
function draw2d(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, pieces: Float32Array) {
  const r = w * 0.048
  const edge = (d: number) => { const t = Math.max(0, Math.min(1, (d + r) / (2 * r))); return t * t * (3 - 2 * t) }
  // How high the outline (1) or the fill (2) is at each pixel, 0..1.
  const heights = (right: 1 | 2) => Array.from({ length: Math.ceil(w) + 1 }, (_, x) => {
    let sum = 0
    for (let i = 0; i < pieces.length; i += 3) sum += edge(x - pieces[i]) - edge(x - pieces[i + right])
    return sum
  })
  const y = (up: number) => h - up * (h - 1.5)
  const under = (ups: number[]) => {
    const path = new Path2D()
    path.moveTo(0, h)
    ups.forEach((up, x) => path.lineTo(x, y(up)))
    path.lineTo(ups.length - 1, h)
    return path
  }
  const drawn = heights(1), line = new Path2D()
  drawn.forEach((up, x) => { if (up > 0.02) line[drawn[x - 1] > 0.02 ? 'lineTo' : 'moveTo'](x, y(up) + 0.7) })
  const filled = ctx.createLinearGradient(0, 0, w, 0)
  filled.addColorStop(0, '#7c3aed')
  filled.addColorStop(1, '#db2777')

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = 'rgb(217 70 239 / 0.13)'
  ctx.fill(under(drawn))
  ctx.lineWidth = 1.4
  ctx.strokeStyle = '#d946ef'
  ctx.stroke(line)
  ctx.fillStyle = filled
  ctx.fill(under(heights(2)))
  // Fainter over the fill.
  ctx.strokeStyle = 'rgb(217 70 239 / 0.4)'
  ctx.stroke(line)
}

/** The Playback panel's frame buffer (docs/SPEC-playback-panel.md): flat at
 *  the source's frame rate, a hill where the frames are AI's. Outlined: ready
 *  on the server; filled: in the browser. The left edge is what plays now. */
export default function AiHill({ pieces, speed, controls, bad }: {
  pieces: AiPiece[]
  /** How many times faster than playback the GPU draws. */
  speed: number
  controls: BrowserPlayerControls
  bad: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLElement>(null)
  const said = useRef({ pieces, speed, controls, at: 0 })
  useEffect(() => {
    const was = said.current
    said.current = { pieces, speed, controls, at: was.at && was.pieces === pieces ? was.at : performance.now() }
  }, [pieces, speed, controls])

  useEffect(() => {
    // A canvas of its own each time: its context is given back on leaving.
    const canvas = document.createElement('canvas')
    canvas.className = 'absolute inset-0 size-full'
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false })
    const ctx2d = gl ? null : canvas.getContext('2d')
    let was = '' // what is on the canvas
    let at: Record<'size' | 'dpr' | 'pieces', WebGLUniformLocation | null> | null = null
    const init = () => {
      if (!gl) return
      was = '' // restored, it comes back empty: drawn again even with nothing moving
      const p = program(gl, VS, FS)
      gl.useProgram(p)
      at = { size: gl.getUniformLocation(p, 'size'), dpr: gl.getUniformLocation(p, 'dpr'), pieces: gl.getUniformLocation(p, 'pieces') }
    }
    const lost = (e: Event) => { e.preventDefault(); at = null }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', init)
    init()
    box.current!.append(canvas)

    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let shown: Poured[] | null = null
    let last = performance.now(), raf = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const { pieces, speed, controls, at: heard } = said.current
      const position = controls.position(), buffered = controls.bufferedAhead()
      const to = targets(pieces, speed, Math.max(0, now - heard) / 1000, position + buffered)
      // What is there on opening is shown as it is; only what comes in pours.
      shown = !shown || still.matches ? to : pour(shown, to, (now - last) / 1000)
      last = now
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1
      const px = (s: number) => ((s - position) / WINDOW) * w
      const data = new Float32Array(MAX * 3)
      shown.filter(p => p.end > position - 6 && p.start < position + WINDOW + 6).slice(0, MAX).forEach((p, i) => {
        data.set([px(p.start), px(p.start + (p.end - p.start) * p.drawn), px(p.start + (p.end - p.start) * p.held)], i * 3)
      })
      // Gone already when a last frame comes in as the bar leaves.
      if (!base.current) return
      base.current.style.transform = `scaleX(${Math.max(0, Math.min(1, buffered / WINDOW))})`
      const key = `${w} ${h} ${dpr} ${data.map(v => Math.round(v * 20))}`
      if (!(ctx2d || at) || !w || key === was) return
      was = key
      const W = Math.round(w * dpr), H = Math.round(h * dpr)
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
      if (ctx2d) draw2d(ctx2d, w, h, dpr, data)
      if (!gl || !at) return
      gl.viewport(0, 0, W, H)
      gl.uniform2f(at.size, w, h)
      gl.uniform1f(at.dpr, dpr)
      gl.uniform3fv(at.pieces, data)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      canvas.removeEventListener('webglcontextlost', lost)
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
    }
  }, [])

  return (
    <div ref={box} aria-hidden="true" className="relative h-13">
      <div className="absolute inset-x-0 bottom-0 h-1 overflow-hidden rounded-full bg-base-content/14">
        <i ref={base} className={`absolute inset-0 origin-left rounded-full ${bad ? 'bg-error' : 'bg-base-content/72'}`} />
      </div>
      <s className="absolute inset-y-0 left-0 z-1 w-0.5 rounded-sm bg-base-content" />
    </div>
  )
}
