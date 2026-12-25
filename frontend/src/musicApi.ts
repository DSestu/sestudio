/** A music API answer as JSON. A failure throws the server's own words, else `name: status`. */
export async function musicJson<T>(name: string, res: Response): Promise<T> {
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { detail?: string } | null)?.detail ?? `${name}: ${res.status}`)
  return res.json()
}

/** Call `/api/music{path}` with an optional JSON body; `name` labels a failure without words. */
export const musicCall = async <T>(name: string, path: string, method = 'GET', body?: unknown): Promise<T> =>
  musicJson(name, await fetch(`/api/music${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
