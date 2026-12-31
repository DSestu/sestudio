import { useEffect, useState } from 'react'

/** Destinations that appear in the nav rail / tab bar. */
export const TABS = ['home', 'search', 'library', 'media', 'notifications', 'music'] as const
export type Tab = (typeof TABS)[number]

/** The nav's destinations in order. Activity is out of it, at the bell in the top card. */
export function navTabs(): Tab[] {
  return ['home', 'media', 'search', 'music', 'library']
}

/**
 * All routable views. `watch` is reachable only by opening a title, `settings`
 * only from the settings control, `person` only from a cast/director credit,
 * `channel` only from a YouTube or Twitch video, `creators` from Discover,
 * `listen` from an audio file of Media —
 * none takes a slot in the nav. `lab/music` needs the server's lab flag, see
 * gateRoute.
 */
export type View = Tab | 'watch' | 'settings' | 'person' | 'channel' | 'creators' | 'listen' | 'lab/music'

const VIEWS: readonly string[] = [...TABS, 'watch', 'settings', 'person', 'channel', 'creators', 'listen', 'lab/music']

/** A lab route without the lab flag is an unknown route: it lands on home. */
export function gateRoute(route: Route, lab: boolean): Route {
  return route.view.startsWith('lab/') && !lab ? { ...route, view: 'home' } : route
}

export interface Route {
  view: View
  params: URLSearchParams
  /** Counts navigations: a link or the back button, never replaceParams. A
   *  view keyed by it starts afresh from the URL each time it is navigated to,
   *  even when the URL it lands on is one it already showed. */
  visit: number
  /** Opened by navigate(), not come back to with the browser's buttons. */
  asked: boolean
}

export function parseHash(): Omit<Route, 'visit' | 'asked'> {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [hashPath, query] = raw.split('?')
  let path = hashPath
  const params = new URLSearchParams(query ?? '')
  // Downloaded and Downloads became Media's two tabs; old links still land.
  if (path === 'downloaded') path = 'media'
  if (path === 'downloads') { path = 'media'; params.set('tab', 'queue') }
  return { view: VIEWS.includes(path) ? (path as View) : 'home', params }
}

function hashFor(view: View, params?: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== '') q.set(k, String(v))
  }
  const query = q.toString()
  return `#/${view}${query ? `?${query}` : ''}`
}

/** *asked* false: only going back to what is there, so nothing new is opened. */
export type Navigate = (view: View, params?: Record<string, string | number | undefined>, asked?: boolean) => void

/**
 * Route state synced to the URL hash, so reloads, deep links and the browser
 * back button behave. Deliberately hand-rolled — a router would be the only
 * runtime dependency added for five routes.
 */
let visits = 0
// The hash the route state was last taken from, so the hashchange that follows
// navigate() re-affirms its visit instead of counting a second one.
let routedHash = ''

function visit(asked: boolean): Route {
  routedHash = window.location.hash
  return { ...parseHash(), visit: ++visits, asked }
}

export function useRoute(): [Route, Navigate] {
  const [route, setRoute] = useState<Route>(() => visit(false))

  useEffect(() => {
    const onHash = () => { if (window.location.hash !== routedHash) setRoute(visit(false)) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate: Navigate = (view, params, asked = true) => {
    const next = hashFor(view, params)
    if (window.location.hash !== next) window.location.hash = next
    // Update synchronously so a caller can wrap navigate() in a View Transition
    // and have the new DOM captured; the hashchange listener re-affirms state
    // for the browser back/forward buttons.
    setRoute(visit(asked))
  }

  return [route, navigate]
}

/**
 * Rewrite the current entry's params without adding a history entry or firing
 * hashchange. Lets a view persist live state (query text, filters) into the
 * URL so browser-back lands on it exactly as it was left.
 */
export function replaceParams(view: View, params?: Record<string, string | number | undefined>) {
  history.replaceState(null, '', hashFor(view, params))
}

/** The current entry's params, read fresh: replaceParams/patchParams change the
 *  URL without updating any route state, so a mounting view reads them here. */
export function currentParams(): URLSearchParams {
  return parseHash().params
}

/**
 * Like replaceParams, but only the given keys change and the rest of the
 * current entry is kept — for a component nested in a view (the downloaded
 * shelf inside a Library tab) that must not wipe the params its host owns.
 * *keepState* keeps what the entry remembers too (usePlace).
 */
export function patchParams(patch: Record<string, string | undefined>, keepState = false) {
  const { view, params } = parseHash()
  const state: unknown = history.state
  replaceParams(view, { ...Object.fromEntries(params), ...patch })
  if (keepState) history.replaceState(state, '')
}
