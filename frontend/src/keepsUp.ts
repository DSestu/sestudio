/** Whether the server makes a re-encoded stream faster than it plays, tried in
 *  the background on the two segments past the one after *at*: what *url*'s
 *  player would be sent, asked for while something else plays. */
export async function keepsUp(url: string, at: number, signal?: AbortSignal): Promise<boolean> {
  const lines = async (address: string) => {
    const answer = await fetch(address, { signal })
    if (!answer.ok) throw new Error(String(answer.status))
    return (await answer.text()).split('\n').map(line => line.trim()).filter(Boolean)
  }
  try {
    const master = new URL(url, window.location.href).href
    const rung = (await lines(master)).find(line => !line.startsWith('#'))
    if (!rung) return false
    const media = new URL(rung, master).href
    const segments: { url: string; seconds: number }[] = []
    let start = 0
    let seconds = 0
    for (const line of await lines(media)) {
      if (line.startsWith('#EXTINF:')) seconds = parseFloat(line.slice(8))
      else if (!line.startsWith('#')) {
        if (start > at + seconds) segments.push({ url: new URL(line, media).href, seconds })
        start += seconds
      }
      if (segments.length === 2) break
    }
    if (!segments.length) return false
    const began = performance.now()
    for (const segment of segments) {
      const answer = await fetch(segment.url, { signal })
      if (!answer.ok) return false
      await answer.arrayBuffer()
    }
    return performance.now() - began < segments.reduce((sum, s) => sum + s.seconds, 0) * 1000
  } catch {
    return false
  }
}
