import { useSyncExternalStore } from 'react'
import { getPreference, putPreference, type PreferenceKey, type Topic } from './api'
import { toast } from './components/music/toast'

// The user's topics and the videos marked "Not for me"
// (docs/SPEC-youtube-explore.md §2.1, §2.5). On the server, so every device has them.

/** Hidden videos remembered: far more than the rows ever show again. */
const MOST_HIDDEN = 1000

function serverList<T>(key: PreferenceKey) {
  let list: T[] = []
  let asked = false
  const listeners = new Set<() => void>()
  const show = (next: T[]) => { list = next; listeners.forEach(l => l()) }
  const read = async () => {
    const value = await getPreference(key)
    return Array.isArray(value) ? value as T[] : []
  }
  return {
    use: () => useSyncExternalStore(
      cb => {
        listeners.add(cb)
        if (!asked) { asked = true; read().then(show, () => { asked = false }) }
        return () => { listeners.delete(cb) }
      },
      () => list,
    ),
    /** Shown at once, then made to the server's own list: another device may have
     *  changed it since. *edit* may run twice, so it must bear that. */
    async change(edit: (list: T[]) => T[]) {
      const before = list
      show(edit(list))
      try {
        const next = edit(await read())
        await putPreference(key, next)
        show(next)
      } catch {
        show(before)
        toast('That could not be saved. Try again.')
      }
    },
  }
}

const hidden = serverList<string>('creators_hidden')
const topics = serverList<Topic>('creators_topics')

/** The addresses of the videos hidden with "Not for me". */
export const useHiddenVideos = hidden.use

/** Hide one video from every row, with a way back. */
export function hideVideo(url: string) {
  void hidden.change(list => [...list.filter(u => u !== url), url].slice(-MOST_HIDDEN))
  toast('Video hidden', () => void hidden.change(list => list.filter(u => u !== url)))
}

export const useTopics = topics.use

export const sameTopic = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Add a topic, or give the one of that name its picture. */
export function addTopic({ name, thumbnail }: Topic) {
  const topic = { name: name.trim(), thumbnail }
  void topics.change(list => list.some(t => sameTopic(t.name, name))
    ? list.map(t => (sameTopic(t.name, name) ? { ...t, thumbnail: t.thumbnail || thumbnail } : t))
    : [...list, topic])
}

export function removeTopic(topic: Topic) {
  void topics.change(list => list.filter(t => !sameTopic(t.name, topic.name)))
  toast(`${topic.name} removed`, () => addTopic(topic))
}
