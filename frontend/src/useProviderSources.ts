import { useEffect, useMemo, useRef, useState } from 'react'
import type { StreamSource } from './api'
import { raceStreams, resolveStream } from './api'
import { DOWNLOADED_PROVIDER, orderProviders, type ProviderStatus } from './providers'
import { verdict, type Entrant, type Measured } from './sourceRace'

/**
 * Resolve one host AND test that its stream is actually readable: a tiny
 * ranged GET through the proxy hits the upstream, so a source that resolves but
 * then 403s (or is otherwise unreachable) is caught here rather than on play.
 */
async function probeSource(e: Entrant, signal: AbortSignal): Promise<StreamSource> {
  const src = await resolveStream({ [e.provider]: e.embed_url }, signal, undefined, e.source)
  const res = await fetch(src.url, { method: 'GET', headers: { Range: 'bytes=0-1' }, signal })
  if (!res.ok) throw new Error(`source returned HTTP ${res.status}`)
  await res.body?.cancel().catch(() => {})
  return src
}

/** How long after playback starts the other sources may still beat it. */
const RACE_MS = 10_000
/** How long a better picture gets to open before playback moves to it. */
const OPEN_MS = 8000

/** How long a local file gets to report its metadata before it counts as dead.
 *  Generous because a big media disk spins down when idle, and waking it takes
 *  well past 8s — long enough to fail a file that plays fine a moment later. */
const DECODE_TIMEOUT = 30000

/**
 * Whether this browser can actually decode what is at *url*.
 *
 * A file on disk can be perfectly reachable and still unplayable: an HLS
 * download that was never remuxed holds MPEG-TS under an `.mp4` name, is served
 * as `video/mp4` on the strength of that name, and is refused by every browser.
 * Only a media element knows, and it knows from the header alone — so this
 * costs a few kilobytes off local disk.
 *
 * Resolves false rather than throwing: an unreadable source is an answer, not
 * an error.
 */
function canDecode(url: string, signal: AbortSignal, limit = DECODE_TIMEOUT): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    const probe = document.createElement('video')
    probe.preload = 'metadata'
    probe.muted = true
    let timer = 0
    const onAbort = () => settle(false)
    const settle = (ok: boolean) => {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      probe.onloadedmetadata = null
      probe.onerror = null
      // Drop the pending request; without the load() the fetch outlives us.
      probe.removeAttribute('src')
      probe.load()
      resolve(ok)
    }
    probe.onloadedmetadata = () => settle(true)
    probe.onerror = () => settle(false)
    signal.addEventListener('abort', onAbort)
    timer = window.setTimeout(() => settle(false), limit)
    probe.src = url
  })
}

export interface ProviderSources {
  /** The open site's hosts, the copy on disk first. */
  providers: string[]
  /** Of those and of the other sites' (by `Entrant.id`), once tried. */
  status: Record<string, ProviderStatus>
  sources: Record<string, StreamSource>  // successfully-tested ones only
  active: string | null
  /** Play this one from now on, trying it first if it was not. */
  select: (id: string) => void
  /** The player gave up on this source. A host's link is resolved
   *  again once, since links expire; after that, or for the copy on disk, the
   *  source is dropped and, if it was playing, reported as `lost`. */
  markFailed: (id: string) => void
  /** Start over: every source tried again, as for a new episode. */
  retry: () => void
  probing: boolean
  /** Why the last source failed, as the server put it; null when none did. */
  failure: string | null
  /** The source that stopped while it was playing, with no other in its place. */
  lost: string | null
}

/** Status map for a fresh episode: nothing is playable until it is tried —
 *  the copy on disk included, since existing and decoding are not the same. */
function seedStatus(providers: string[]): Record<string, ProviderStatus> {
  return Object.fromEntries(
    providers.map(p => [p, 'loading']),
  ) as Record<string, ProviderStatus>
}

/** One episode's race, from its opening to the next one's. */
interface Race {
  /** Aborted when the episode is left. */
  life: AbortController
  /** The requests trying sources; aborted once the race is over. */
  tries: AbortController[]
  entered: Map<string, Entrant>
  /** Entered, and still being tried or measured. */
  open: Set<string>
  failed: Set<string>
  measured: Record<string, Measured>
  /** `RACE_MS` went by: judged on what answered. */
  late: boolean
  /** A better picture is being opened. */
  opening: boolean
  /** Nothing replaces what plays any more. */
  over: boolean
  /** The copy on disk is still being checked: it outranks every host, so one
   *  that answers meanwhile waits its turn. */
  localPending: boolean
  /** Picked by hand before it was tried: plays once it answers. */
  wanted: string | null
  /** What played before the move to a better picture, to go back to. */
  before: string | null
  /** Sources resolved again after they died: once each. */
  renewed: Set<string>
  timer: number
}

/**
 * Try every source of an episode at once — the open site's hosts and the other
 * sites' (`others`) — and play the first to load, there and then. If one then
 * turns out to have a better picture, playback moves to it, once (see
 * `verdict`); then, or when none does, whatever is still being tried ends.
 * A source picked by hand is never replaced.
 *
 * A downloaded copy (`downloadedSource`) wins the screen whenever it plays at
 * all, and ends the race; but it has to earn that like anything else: it is
 * checked with `canDecode`, against local disk rather than the network, so the
 * wait is short. It was once trusted unprobed on the grounds that the file is
 * known to exist — which let an unplayable container (MPEG-TS under an `.mp4`
 * name) hold the player on a spinner for ever, silently, because a source that
 * never loads never errors either, and so never falls back.
 *
 * While that check is outstanding a remote that answers first fills in its chip
 * but does not take the screen; it takes over only if the local copy turns out
 * not to decode. `markFailed('downloaded')` remains the escape hatch for a file
 * that dies later, mid-playback.
 */
export function useProviderSources(
  embedUrls: Record<string, string>,
  source: string,
  providerOrder: string[] | undefined,
  downloadedSource: StreamSource | null,
  /** The other sites' hosts, which may come in one site at a time. Memoised. */
  others: Entrant[],
  /** More of them may still come. */
  othersPending: boolean,
  /** Lines of picture past which more would not show. */
  enough: number,
): ProviderSources {
  // Keyed on a string so a fresh array identity doesn't re-trigger probing.
  const orderKey = providerOrder?.join('|') ?? ''
  const local = downloadedSource
  const own = useMemo<Entrant[]>(
    () => orderProviders(Object.keys(embedUrls), orderKey ? orderKey.split('|') : undefined)
      .map(p => ({ id: p, source, provider: p, embed_url: embedUrls[p] })),
    [embedUrls, orderKey, source],
  )
  const providers = useMemo(
    () => [...(local ? [DOWNLOADED_PROVIDER] : []), ...own.map(e => e.id)],
    [local, own],
  )

  const [status, setStatus] = useState<Record<string, ProviderStatus>>(
    () => seedStatus(providers),
  )
  const [sources, setSources] = useState<Record<string, StreamSource>>({})
  const [active, setActive] = useState<string | null>(null)
  const [probing, setProbing] = useState(true)
  // Why the last source failed, as the server put it: shown when none is left.
  const [failure, setFailure] = useState<string | null>(null)
  // The host that stopped while it was playing. Nothing takes over by itself:
  // the caller counts down to the next one, and the viewer can cancel.
  const [lost, setLost] = useState<string | null>(null)
  const sourcesRef = useRef<Record<string, StreamSource>>({})
  const activeRef = useRef<string | null>(null)
  const raceRef = useRef<Race | null>(null)
  // Read as answers come in, long after the render that started the race.
  const latest = useRef({ own, others, othersPending, enough })
  useEffect(() => { latest.current = { own, others, othersPending, enough } })
  // Bumped by `retry` to try everything again.
  const [round, setRound] = useState(0)

  const setActiveBoth = (p: string | null) => { activeRef.current = p; setActive(p) }
  const mark = (ids: Iterable<string>, st: ProviderStatus) =>
    setStatus(prev => ({ ...prev, ...Object.fromEntries([...ids].map(id => [id, st])) }))

  const reset = () => {
    setStatus(seedStatus(providers))
    setFailure(null)
    setLost(null)
    setSources({})
    // Plain setter, not setActiveBoth: this can run during render, and the ref
    // is the effect's to assign (it does so before awaiting anything).
    setActive(null)
    setProbing(true)
  }

  // Reset when the episode (embedUrls) changes without remounting the consumer,
  // so the video player element can persist across episodes (keeps fullscreen).
  // The local copy is part of that identity: switching language swaps the file.
  const [prev, setPrev] = useState<{ embeds: Record<string, string>; local: StreamSource | null }>(
    () => ({ embeds: embedUrls, local }),
  )
  if (prev.embeds !== embedUrls || prev.local !== local) {
    setPrev({ embeds: embedUrls, local })
    reset()
  }

  /** The race is over: end what is still being tried. */
  const finish = (race: Race) => {
    race.over = true
    window.clearTimeout(race.timer)
    for (const t of race.tries.splice(0)) t.abort()
    mark([...race.open].filter(id => !sourcesRef.current[id]), 'idle')
    race.open.clear()
    setProbing(false)
  }

  /** Whether the news in so far moves playback, or ends the race. */
  const judge = (race: Race) => {
    const { own, others, othersPending, enough } = latest.current
    const playing = activeRef.current
    const final = race.late || (!race.open.size && !othersPending)
    if (!race.over && !race.opening && playing && playing !== DOWNLOADED_PROVIDER) {
      const { over, to } = verdict(playing, [...own, ...others], race.measured, enough, final)
      if (to) void moveTo(race, to)
      else if (over) finish(race)
    }
    if (final && !race.localPending) setProbing(false)
  }

  /** Move playback to a better picture, once it is known to open here: the
   *  player says nothing of an MP4 that does not, and waits for ever. */
  const moveTo = async (race: Race, id: string) => {
    const src = sourcesRef.current[id]
    race.opening = true
    const opens = src.kind !== 'mp4' || await canDecode(src.url, race.life.signal, OPEN_MS)
    race.opening = false
    // Left, or one was picked by hand meanwhile.
    if (race.life.signal.aborted || race.over) return
    if (opens) {
      race.before = activeRef.current
      setActiveBoth(id)
      finish(race)
      return
    }
    delete race.measured[id]
    delete sourcesRef.current[id]
    setSources(prev => { const next = { ...prev }; delete next[id]; return next })
    fail(race, id, 'this browser could not open it')
    judge(race)
  }

  /** Put a source that answered on screen, when nothing is. */
  const claim = (race: Race, id: string) => {
    if (activeRef.current !== null) return
    setLost(null)
    setActiveBoth(id)
    race.timer = window.setTimeout(() => { race.late = true; judge(race) }, RACE_MS)
  }

  const fail = (race: Race, id: string, why: string) => {
    race.open.delete(id)
    race.failed.add(id)
    if (race.wanted === id) race.wanted = null
    mark([id], 'failed')
    setFailure(why)
  }

  /** Try *list* at once, alongside whatever is being tried already. */
  const enter = (race: Race, list: Entrant[]) => {
    if (!list.length) return
    const asked = new AbortController()
    race.tries.push(asked)
    for (const e of list) {
      race.entered.set(e.id, e)
      race.open.add(e.id)
      race.failed.delete(e.id)
    }
    mark(list.map(e => e.id), 'loading')
    setProbing(true)
    raceStreams(list, news => {
      if (asked.signal.aborted) return
      const { id } = news
      if ('error' in news) fail(race, id, news.error)
      else if ('stream' in news) {
        sourcesRef.current[id] = news.stream
        setSources(prev => ({ ...prev, [id]: news.stream }))
        mark([id], 'ok')
        if (race.wanted === id) {
          setLost(null)
          setActiveBoth(id)
          finish(race)
          return
        }
        // The first to load plays at once: how good the others are is learnt after.
        if (!race.localPending) claim(race, id)
      } else {
        race.open.delete(id)
        race.measured[id] = news
      }
      judge(race)
    }, asked.signal)
      .then(() => 'the server stopped trying it', (e: unknown) => (e instanceof Error ? e.message : String(e)))
      .then(why => {
        if (asked.signal.aborted) return
        // Cut short: what loaded still plays, the rest did not answer.
        for (const e of list) {
          if (!race.open.delete(e.id) || sourcesRef.current[e.id]) continue
          fail(race, e.id, why)
        }
        judge(race)
      })
  }

  useEffect(() => {
    const race: Race = {
      life: new AbortController(), tries: [], entered: new Map(), open: new Set(), failed: new Set(),
      measured: {}, late: false, opening: false, over: false, localPending: local !== null, wanted: null, before: null, renewed: new Set(), timer: 0,
    }
    raceRef.current = race
    sourcesRef.current = {}
    activeRef.current = null

    if (local) {
      const playLocal = () => {
        sourcesRef.current[DOWNLOADED_PROVIDER] = local
        setSources(prev => ({ ...prev, [DOWNLOADED_PROVIDER]: local }))
        mark([DOWNLOADED_PROVIDER], 'ok')
        race.localPending = false
        setActiveBoth(DOWNLOADED_PROVIDER)
        for (const e of own) race.open.add(e.id)
        finish(race)
      }
      if (local.ready) playLocal()
      else {
        void canDecode(local.url, race.life.signal).then(ok => {
          if (race.life.signal.aborted) return
          if (ok) { playLocal(); return }
          race.localPending = false
          mark([DOWNLOADED_PROVIDER], 'failed')
          // Hand the screen to whichever host answered while we were waiting;
          // if none has yet, the next one to answer claims it itself.
          const ready = [...own, ...latest.current.others].find(e => sourcesRef.current[e.id])
          if (ready) claim(race, ready.id)
          judge(race)
        })
      }
    }
    if (!race.over) enter(race, own)
    return () => {
      race.life.abort()
      window.clearTimeout(race.timer)
      for (const t of race.tries) t.abort()
    }
    // The helpers only read refs and set state; `own` changes order as the
    // settings load, which settles ties and starts nothing over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedUrls, source, local, round])

  // The other sites join as each is found, until the race is over.
  useEffect(() => {
    const race = raceRef.current
    if (!race || race.over) return
    enter(race, others.filter(e => !race.entered.has(e.id)))
    judge(race)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [others, othersPending, embedUrls, source, local, round])

  const select = (id: string) => {
    const race = raceRef.current
    if (!race) return
    race.before = null
    finish(race)
    if (sourcesRef.current[id]) {
      setLost(null)
      setActiveBoth(id)
      return
    }
    // Ended untried: what plays goes on until it answers.
    const e = [...own, ...others].find(x => x.id === id)
    if (!e) return
    race.wanted = id
    enter(race, [e])
  }

  const drop = (id: string) => {
    const race = raceRef.current
    mark([id], 'failed')
    delete sourcesRef.current[id]
    setSources(prev => { const next = { ...prev }; delete next[id]; return next })
    race?.failed.add(id)
    if (activeRef.current !== id) return
    const back = race?.before
    if (race) race.before = null
    // The better picture did not play: back to the one that did.
    if (back && sourcesRef.current[back]) { setActiveBoth(back); return }
    setActiveBoth(null)
    setLost(id)
    // Nothing in hand to take over: those the race ended without trying.
    if (race && !Object.keys(sourcesRef.current).length) {
      race.over = false
      enter(race, [...own, ...others].filter(e => !race.failed.has(e.id) && !race.open.has(e.id)))
    }
  }

  const markFailed = (id: string) => {
    const race = raceRef.current
    const e = race?.entered.get(id)
    if (!race || !e || race.renewed.has(id)) {
      drop(id)
      return
    }
    race.renewed.add(id)
    const { signal } = race.life
    // The source stays meanwhile: the player still holds it, and its chip spins.
    mark([id], 'loading')
    probeSource(e, signal).then(
      src => {
        if (signal.aborted) return
        sourcesRef.current[id] = src
        setSources(prev => ({ ...prev, [id]: src }))
        mark([id], 'ok')
      },
      (e: unknown) => {
        if (signal.aborted) return
        if (e instanceof Error) setFailure(e.message)
        drop(id)
      },
    )
  }

  const retry = () => {
    reset()
    setRound(r => r + 1)
  }

  return { providers, status, sources, active, select, markFailed, retry, probing, failure, lost }
}
