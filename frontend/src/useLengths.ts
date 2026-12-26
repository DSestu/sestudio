import { useEffect, useState } from 'react'
import { folderLengths } from './api'
import { mediaKey } from './browsePath'

/** What was read since the page was opened, by the file's key. In memory only: a key can name a private file. */
const known = new Map<string, number>()
const AGAIN_MS = 2000

/**
 * How long the videos under some folders run, read by the server when nobody had
 * asked yet (docs/SPEC-media.md §7). *reading* is there until all are in.
 */
export function useLengths(folders: { storage: string; path: string }[]): {
  secondsOf: (key: string) => number | undefined
  reading?: { done: number; total: number }
} {
  const asked = JSON.stringify(folders)
  const [at, setAt] = useState<{ asked: string; done: number; total: number }>()
  useEffect(() => {
    const todo = JSON.parse(asked) as { storage: string; path: string }[]
    if (!todo.length) return
    let timer = 0
    let gone = false
    const read = async () => {
      const got = await Promise.all(todo.map(async f => {
        const { total, lengths } = await folderLengths(f.storage, f.path)
        for (const [path, s] of Object.entries(lengths)) known.set(mediaKey(f.storage, path), s)
        return { total, done: Object.keys(lengths).length }
      }))
      if (gone) return
      const done = got.reduce((n, g) => n + g.done, 0), total = got.reduce((n, g) => n + g.total, 0)
      setAt({ asked, done, total })
      if (done < total) timer = window.setTimeout(() => void read().catch(stop), AGAIN_MS)
    }
    // A storage that went away: what is known stays, and the list is no longer waiting.
    const stop = () => { if (!gone) setAt({ asked, done: 0, total: 0 }) }
    read().catch(stop)
    return () => { gone = true; clearTimeout(timer) }
  }, [asked])
  const now = at?.asked === asked ? at : undefined
  return { secondsOf: key => known.get(key), reading: now && now.done < now.total ? now : undefined }
}
