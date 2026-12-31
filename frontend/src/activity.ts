// The Activity page's feed: what one filter shows, page by page, with the
// unread counts of every filter.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getActivity,
  type ActivityCounts,
  type ActivityItem,
  type ActivityPage,
  type ActivityShow,
  type ReadTarget,
} from './api'
import { markRead, markUnread, refreshNotifications, stamped } from './notifications'

interface State {
  /** The filter *items* belong to: they stay up, dimmed, while the next loads. */
  asked: string
  items: ActivityItem[]
  more: boolean
  failed: boolean
}

const NO_COUNTS: ActivityCounts = { all: 0, titles: 0, channels: 0, watchers: {} }

/** A fresh first page over what was loaded before it: older pages stay. */
export function mergeFirst(page: ActivityPage, held: ActivityItem[]): ActivityItem[] {
  const last = page.items[page.items.length - 1]
  if (!page.more || !last) return page.items
  const fresh = new Set(page.items.map(i => i.key))
  return [...page.items, ...held.filter(i => i.id < last.id && !fresh.has(i.key))]
}

const stampItems = (items: ActivityItem[], ids: Set<number>, read: boolean) =>
  items.map(i => (i.events.some(e => ids.has(e.id)) ? { ...i, events: stamped(i.events, ids, read) } : i))

export function useActivity(show: ActivityShow, unreadOnly: boolean) {
  const asked = `${show}|${unreadOnly}`
  const [state, setState] = useState<State>({ asked: '', items: [], more: false, failed: false })
  const [counts, setCounts] = useState(NO_COUNTS)
  // Only the last request may answer: a slow one for another filter must not.
  const run = useRef(0)

  const load = useCallback(async () => {
    const mine = ++run.current
    try {
      const page = await getActivity({ show, unreadOnly })
      if (mine !== run.current) return
      setCounts(page.counts)
      setState(s => ({
        asked,
        items: s.asked === asked ? mergeFirst(page, s.items) : page.items,
        // Older pages still held keep what they knew of the end.
        more: page.more && (s.asked !== asked || s.items.length <= page.items.length || s.more),
        failed: false,
      }))
    } catch {
      if (mine === run.current) setState(s => ({ ...s, failed: true }))
    }
  }, [show, unreadOnly, asked])

  useEffect(() => {
    const refresh = () => void load()
    refresh()
    // Nothing pushes what the watchers find, so coming back is when to look.
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [load])

  /** Rejects when it fails, for the caller to offer a retry. */
  async function loadMore() {
    const mine = run.current
    const page = await getActivity({ show, unreadOnly, before: state.items[state.items.length - 1]?.id })
    if (mine !== run.current) return
    setCounts(page.counts)
    setState(s => {
      const held = new Set(s.items.map(i => i.key))
      return { ...s, items: [...s.items, ...page.items.filter(i => !held.has(i.key))], more: page.more }
    })
  }

  const stamp = (ids: number[], read: boolean) =>
    setState(s => ({ ...s, items: stampItems(s.items, new Set(ids), read) }))

  /** Mark read; resolves to the event ids that changed, rejects (and puts the
   *  rows back) when it could not be saved. */
  async function read(target: ReadTarget): Promise<number[]> {
    if ('ids' in target) stamp(target.ids, true)
    try {
      const result = await markRead(target)
      setCounts(result.counts)
      stamp(result.ids, true)
      // A whole filter cleared may reach past what is loaded.
      if (!('ids' in target)) void load()
      return result.ids
    } catch (error) {
      if ('ids' in target) stamp(target.ids, false)
      throw error
    }
  }

  async function undoRead(ids: number[]): Promise<void> {
    setCounts((await markUnread(ids)).counts)
    stamp(ids, false)
    // With Unread only on, what was cleared may have left the list for good.
    void load()
  }

  const current = state.asked === asked
  return {
    items: state.items,
    counts,
    /** The items on screen answer the filter that is on. */
    current,
    more: current && state.more,
    failed: state.failed,
    /** After a watcher was checked or removed. */
    reload: () => { void load(); void refreshNotifications() },
    loadMore,
    read,
    undoRead,
  }
}
