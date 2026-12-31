import { useEffect, useState } from 'react'

/** How long a list is shown again without asking. The server keeps them longer. */
const KEEP_MS = 10 * 60_000

const kept = new Map<string, { at: number; list: unknown[] }>()
const asking = new Map<string, Promise<unknown[]>>()

function ask<T>(key: string, load: () => Promise<T[]>): Promise<T[]> {
  const running = asking.get(key) as Promise<T[]> | undefined
  if (running) return running
  const run = load().then(list => {
    kept.set(key, { at: Date.now(), list })
    return list
  }).finally(() => asking.delete(key))
  asking.set(key, run)
  return run
}

/**
 * A list from the server, kept a while so that going from a page to another and
 * back never blinks. Null while it loads, or with no *key*; empty when it fails:
 * a row that can't be filled just isn't drawn. *key* names what *load* asks for.
 */
export function useList<T>(key: string | null, load: () => Promise<T[]>): T[] | null {
  const [found, setFound] = useState<{ key: string; list: T[] } | null>(null)
  useEffect(() => {
    if (!key) return
    const hit = kept.get(key)
    if (hit && Date.now() - hit.at < KEEP_MS) return
    let alive = true
    ask(key, load).then(list => { if (alive) setFound({ key, list }) }, () => { if (alive) setFound({ key, list: [] }) })
    return () => { alive = false }
    // `load` is new on every render; the key says when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!key) return null
  return found?.key === key ? found.list : (kept.get(key)?.list as T[] | undefined) ?? null
}
