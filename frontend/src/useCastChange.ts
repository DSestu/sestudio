import { useEffect, useRef, useState } from 'react'
import { castAsk, pickVoices, readAsk, writeAsk, type VoicesAsk } from './aiVoices'
import { castLive, castSetTracks, castTracks, mediaPlan } from './api'
import { setTvFps, setTvQuality } from './browserFps'
import { castReplaceMedia, castSetTextTrack } from './cast'
import { sayLostPlace } from './castState'
import { dlnaSeek, getDlnaState, refreshDlna } from './dlnaControl'
import type { CastPlayback } from './useCastPlayback'
import type { useCastTracks } from './useCastTracks'

/** What may be changed of a cast: one of these at a time. */
export interface Wanted {
  /** A height, 0 for the source's. */
  quality?: number
  /** 0 for the source's. */
  fps?: number
  ask?: Partial<VoicesAsk>
  /** The place of a track among those listed; null for no captions. */
  audio?: number
  caption?: number | null
}
export interface Job {
  tab: 'picture' | 'sound'
  want: Wanted
  /** In words: what was asked, and what plays on if that is refused. */
  asked: string
  still: string
}
type Now = { play: CastPlayback; tracks: ReturnType<typeof useCastTracks> }

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** A TV restarted for a change is put back where it was. */
async function comeBack(at: number) {
  await wait(1500) // let the renderer load
  if (at > 5 && !await dlnaSeek(at)) sayLostPlace(at)
}

/** Whether the server says the TV is sent this. */
async function takes(quality: number, fps: number): Promise<boolean> {
  for (let i = 0; i < 6; i++) {
    await refreshDlna()
    const tv = getDlnaState()
    if (!tv.connected) return false
    if (tv.quality === null || (tv.quality === quality && tv.fps === fps)) return true
    await wait(700)
  }
  return false
}

/** Have the cast play *want*; throws when it did not take it. False when there
 *  is nothing to wait for. In place while it stays re-encoded; moving onto the
 *  re-encoded stream, or back to the video as it is, loads it again from where
 *  it was. */
async function apply(want: Wanted, { play, tracks }: Now): Promise<boolean> {
  const tv = play.target === 'dlna', at = play.position
  const quality = want.quality ?? play.quality, fps = want.fps ?? play.fps
  const asked = play.voices?.asked
  if (want.caption !== undefined && !tv) {
    if (!await castSetTextTrack(want.caption === null ? null : tracks.captionId(want.caption))) throw new Error('refused')
    return false
  }
  if (want.audio !== undefined || want.caption !== undefined) {
    const next = {
      audio: want.audio === undefined ? undefined : tracks.audioId(want.audio),
      lang: want.caption === undefined ? undefined : want.caption === null ? '' : tracks.lang(want.caption),
    }
    if (!tv && !play.liveId) {
      await castReplaceMedia(await mediaPlan({ url: play.url, screen: 'chromecast', quality, fps, audio: next.audio, ai: asked }), quality)
    } else if (await castSetTracks(play.liveId, next)) await comeBack(at)
    tracks.now(next)
    return true
  }
  const ask = want.ask && castAsk(writeAsk({ ...readAsk(asked), ...want.ask }), play.target)
  if (tv) {
    if (await castLive('dlna', quality, fps, ask)) await comeBack(at)
    if (!await takes(quality, fps)) throw new Error('refused')
  } else {
    // The voice may have been changed since it was loaded.
    const audio = (await castTracks(play.url)).audio_now
    const plan = await mediaPlan({ url: play.url, screen: 'chromecast', quality, fps, audio, ai: ask ?? asked })
    if (ask !== undefined && play.liveId) await castLive(play.liveId, quality, plan.fps, ask)
    else if (new URL(plan.url, play.url).href !== play.url) {
      if (plan.mode === 'untouched' || !play.liveId) await castReplaceMedia(plan, quality)
      else await castLive(play.liveId, quality, plan.fps)
    }
    // Those are in the picture: its own on top would be read twice.
    if (want.ask?.subs) await castSetTextTrack(null)
  }
  if (ask !== undefined) {
    play.sendingVoices(ask)
    // For the next episode too.
    if (play.ep) pickVoices(play.ep, want.ask!)
  }
  if (want.quality !== undefined) setTvQuality(quality)
  if (want.fps !== undefined) setTvFps(fps)
  return true
}

/** Applies one job at a time. One asked meanwhile waits for its tab's place,
 *  and takes it from the one already waiting there. */
export function changer(apply: (job: Job) => Promise<boolean>, on: {
  /** The TV took it; *later*: it shows once what the TV holds has played. */
  took: (job: Job, later: boolean) => void
  /** It did not, and nothing else was asked in its place. */
  refused: (job: Job) => void
  over: (job: Job) => void
}): (job: Job) => Promise<void> {
  const next: Partial<Record<Job['tab'], Job>> = {}
  let running = false
  return async job => {
    next[job.tab] = job
    if (running) return
    running = true
    for (let now; (now = next.picture ?? next.sound);) {
      delete next[now.tab]
      try {
        on.took(now, await apply(now))
      } catch {
        if (!next[now.tab]) on.refused(now)
      }
      on.over(now)
    }
    running = false
  }
}

/** The changes asked of a cast. Each is *pending* until the server or the TV
 *  took it, and kept for the next video only then; *refused* else. */
export function useCastChange(now: Now) {
  const latest = useRef(now)
  useEffect(() => { latest.current = now })
  const [pending, setPending] = useState<Partial<Record<Job['tab'], Job>>>({})
  const [refused, setRefused] = useState<Job | null>(null)
  const [changed, setChanged] = useState<{ to: string; secs: number | null } | null>(null)
  const queue = useRef<ReturnType<typeof changer>>(null)

  useEffect(() => {
    if (!changed) return
    const t = window.setTimeout(() => setChanged(null), Math.max(4, Math.min(20, changed.secs ?? 0)) * 1000)
    return () => window.clearTimeout(t)
  }, [changed])

  return {
    pending, refused, changed,
    change(job: Job) {
      setRefused(null)
      setChanged(null)
      setPending(p => ({ ...p, [job.tab]: job }))
      queue.current ??= changer(j => apply(j.want, latest.current), {
        took: (j, later) => { if (later) setChanged({ to: j.asked, secs: latest.current.play.sent }) },
        refused: setRefused,
        over: j => setPending(p => p[j.tab] === j ? { ...p, [j.tab]: undefined } : p),
      })
      void queue.current(job)
    },
  }
}
export type CastChange = ReturnType<typeof useCastChange>
