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
    let at: Record<'size' | 'dpr' | 'pieces', WebGLUniformLocation | null> | null = null
    const init = () => {
      if (!gl) return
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
    let last = performance.now(), was = '', raf = 0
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
      if (!gl || !at || !w || key === was) return
      was = key
      const W = Math.round(w * dpr), H = Math.round(h * dpr)
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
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
