import { program } from './components/music/timeline/gl'

const VS = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`

/** What a frame of a strip is made of, seconds past the last one in *dt* and
 *  *w* × *h* CSS px large. */
export interface Drawing<U extends string> {
  /** The same key draws nothing: it is on the canvas already. */
  key: string
  gl: (gl: WebGL2RenderingContext, at: Record<U, WebGLUniformLocation | null>) => void
  /** The same without WebGL (a browser with no GPU), scaled to CSS px and cleared. */
  flat: (ctx: CanvasRenderingContext2D) => void
}

/** Draw a strip of the Playback panel's buffer in *box*, every frame, with the
 *  fragment shader *fs* over all of it. The shader is given `size` (CSS px) and
 *  `dpr`, and *uniforms* by the drawing. Returns what ends it. */
export function strip<U extends string>(
  box: HTMLElement, fs: string, uniforms: U[], frame: (w: number, h: number, dt: number) => Drawing<U> | null,
): () => void {
  // A canvas of its own each time: its context is given back on leaving.
  const canvas = document.createElement('canvas')
  canvas.className = 'absolute inset-0 size-full'
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false })
  const ctx = gl ? null : canvas.getContext('2d')
  let was = '' // what is on the canvas
  let at: Record<U | 'size' | 'dpr', WebGLUniformLocation | null> | null = null
  const init = () => {
    if (!gl) return
    was = '' // restored, it comes back empty: drawn again even with nothing moving
    const p = program(gl, VS, fs)
    gl.useProgram(p)
    at = Object.fromEntries(['size', 'dpr', ...uniforms].map(u => [u, gl.getUniformLocation(p, u)])) as typeof at
  }
  const lost = (e: Event) => { e.preventDefault(); at = null }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', init)
  init()
  box.append(canvas)

  let last = performance.now(), raf = 0
  const draw = (now: number) => {
    raf = requestAnimationFrame(draw)
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1
    const next = frame(w, h, (now - last) / 1000)
    last = now
    if (!next || !(ctx || at) || !w) return
    const key = `${w} ${h} ${dpr} ${next.key}`
    if (key === was) return
    was = key
    const W = Math.round(w * dpr), H = Math.round(h * dpr)
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      next.flat(ctx)
    }
    if (!gl || !at) return
    gl.viewport(0, 0, W, H)
    gl.uniform2f(at.size, w, h)
    gl.uniform1f(at.dpr, dpr)
    next.gl(gl, at)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  raf = requestAnimationFrame(draw)
  return () => {
    cancelAnimationFrame(raf)
    canvas.removeEventListener('webglcontextlost', lost)
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    canvas.remove()
  }
}
