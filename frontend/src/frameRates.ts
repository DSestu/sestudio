/** What to call a frame rate in a menu: a whole number unless it is not
 *  (23.976 reads as 23.98). */
export function fpsLabel(fps: number): string {
  return `${Number.isInteger(fps) ? fps : fps.toFixed(2)} fps`
}

/** Outline and glow, in the AI mark's colours, on a picked rate whose AI
 *  frames are on screen; eased in and out as they come and go. */
export const LIVE_GLOW = 'ring-2 ring-fuchsia-500 ring-offset-1 ring-offset-base-100 shadow-[0_0_14px_2px_rgba(219,39,119,0.55)]'
export const GLOW_EASE = 'transition-shadow duration-500'

/** Whether *fps* is drawn by AI from a *source* that has fewer frames. */
export function isDrawn(fps: number, source: number): boolean {
  return source > 0 && fps > source + 0.5
}

/** *url* — one of the server's quality ladders — at *fps*, 0 for the source's own. */
export function withFps(url: string, fps: number): string {
  const [path, query = ''] = url.split('?')
  const params = new URLSearchParams(query)
  params.delete('fps')
  if (fps) params.set('fps', String(fps))
  return `${path}?${params}`
}

/** *url* — a provider's master proxied as it is (YouTube, Twitch) — cut to its
 *  variant at most *height* tall, or to its best for 0. Never the whole master:
 *  a Chromecast left to pick from it starts, and stays, at a low bitrate. */
export function withHeight(url: string, height: number): string {
  const [path, query = ''] = url.split('?')
  const params = new URLSearchParams(query)
  params.delete('height')
  params.delete('best')
  params.set(height ? 'height' : 'best', String(height || 1))
  return `${path}?${params}`
}

/** *url* — a provider's master proxied as it is, cut or not — as the server's
 *  re-encoded playlist of it, the one other frame rates are drawn from. */
export function framesOfMaster(url: string): string {
  const [path, query = ''] = url.split('?')
  const params = new URLSearchParams(query)
  params.delete('height')
  params.delete('best')
  return `${path.replace('/api/stream/proxy', '/api/stream/hls')}?${params}`
}

/** Whether *url* is a proxied master cut to one of its own variants. */
export function isOwnQualityCut(url: string): boolean {
  return /\/api\/stream\/proxy\?.*[?&](height|best)=/.test(url)
}

/** The server's re-encoded playlist a source plays from, if it does: only those
 *  can be sent at another frame rate. */
export function ladderUrlOf(source: { kind: string; proxy_url: string } | null | undefined): string | null {
  return source?.kind === 'hls' && /\/api\/(downloaded|stream)\/hls\?/.test(source.proxy_url)
    ? source.proxy_url
    : null
}

/** The re-encoded playlist a source can be played from at another frame rate:
 *  the one it plays from, or one it switches to for that alone. */
export function framesUrlOf(source: { kind: string; proxy_url: string; frames_url?: string } | null | undefined): string | null {
  return ladderUrlOf(source) ?? source?.frames_url ?? null
}
