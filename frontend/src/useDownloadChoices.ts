import { useEffect, useState } from 'react'
import { checkDownloads, type DownloadDestination, type DownloadItem, type PreparePart } from './api'
import { firstImprove, improvesOf, improveTime, playerImprove, totalLength, type Improve } from './improve'
import { splitPrivate } from './privateLists'
import { usePrivateOpen } from './privateMode'
import { useStorages, videoStorages } from './storageChoice'
import { writable } from './transfers'
import { useVoicesSetup } from './useAiSetup'
import { useMediaOptions } from './useMediaOptions'

/** What is made of each item, as sent with it; null for the original alone. */
export type Make = Pick<DownloadItem, 'improve' | 'prepare'>

/** The video on screen, for what it can be improved to. */
export interface OnScreen {
  url?: string
  /** What the player is set to, offered first. */
  fps: number
  quality: number | undefined
  seconds: number
  /** How long a picked video is, 0 when unknown. */
  secondsOf: (item: DownloadItem) => number
}

/**
 * Where a download goes and what is made of it: the same choices in the watch
 * page's panel and in Search's dialog.
 */
export function useDownloadChoices({ destination, playing, live = false, audio = false, enabled = true, itemsFor }: {
  /** Default destination from settings. */
  destination: DownloadDestination
  playing?: OnScreen
  /** A live broadcast: there is no whole video to improve. */
  live?: boolean
  /** Offer "Audio only" when every item is a YouTube video. */
  audio?: boolean
  enabled?: boolean
  /** What to download; *copies*: what is on disk is wanted too, to improve or prepare it, or save it here. */
  itemsFor: (copies: boolean) => DownloadItem[]
}) {
  // Where server downloads land: a storage (SPEC-storage §8.2).
  const storages = useStorages()
  const target = storages.find(s => s.download)
  // Private mode only: a private storage can take this download instead of the target (M2).
  const priv = usePrivateOpen() ? splitPrivate(videoStorages(storages)).priv : []
  const [saveTo, setSaveTo] = useState('')
  const [wantedDest, setDest] = useState(destination)
  const [audioWanted, setAudioOnly] = useState(false)

  // Original or Improved, and what Improved changes: as the player is set until picked.
  const [picked, setPicked] = useState<Improve | null>(null)
  const speed = picked?.speed ?? 1
  const options = useMediaOptions(playing?.url, enabled && !!playing?.url, playing?.quality, speed)
  const lists = improvesOf(options)
  const inPlayer = playing ? playerImprove(options, playing.quality, playing.fps) : null
  const [kind, setKind] = useState<'original' | 'improved' | 'prepare' | null>(null)
  const wantsImproved = (kind ?? (inPlayer ? 'improved' : 'original')) === 'improved'

  // Or its AI voices and subtitles made ahead, where these are switched on and ready.
  const [setup] = useVoicesSetup()
  const parts = setup?.parts ?? []
  const [pickedParts, setPrepare] = useState<PreparePart[] | null>(null)
  const wantsPrepared = kind === 'prepare' && wantedDest === 'server' && !live && parts.length > 0

  const items = itemsFor(wantedDest === 'device' || wantsPrepared || (wantsImproved && !live))
  // Only on a storage nothing can be written to: a new file has to go to this device.
  const onlyDisk = items.length > 0 && items.every(i => !i.embed_url)
  const readOnly = onlyDisk ? storages.find(s => !writable(s) && items.some(i => i.original?.startsWith(`${s.id}:`))) : undefined
  const dest = readOnly ? 'device' : wantedDest
  const canAudio = audio && dest === 'server' && items.length > 0 && items.every(i => i.source === 'youtube')
  const audioOnly = canAudio && audioWanted
  // On the server already, its original has nowhere to go.
  const originalHere = !(onlyDisk && dest === 'server')
  const canImprove = !live && !audioOnly
  const canPrepare = canImprove && dest === 'server' && parts.length > 0
  const prepare = canPrepare && wantsPrepared ? pickedParts ?? parts.slice(0, 1) : undefined
  const improved = canImprove && !prepare && (!originalHere || wantsImproved)
  const { fps, height } = picked ?? inPlayer ?? firstImprove(options)
  // A rate AI draws at one speed may be under the video's own at another.
  const improve: Improve | undefined = improved
    ? { fps: lists.rates.includes(fps) ? fps : 0, height, ...(speed < 1 && { speed }) } : undefined
  const make: Make | null = prepare ? { prepare } : improve ? { improve } : null
  const seconds = playing ? totalLength(items, playing.secondsOf, playing.seconds || options?.length || 0) : 0
  const work = improve && improveTime(options, improve, seconds)

  return {
    items, target, dest, setDest, readOnly, priv, saveTo, setSaveTo,
    canAudio, audioOnly, setAudioOnly,
    canImprove, originalHere, improve, setKind, setPicked, options, lists, work, seconds, quality: playing?.quality,
    onlyDisk, canPrepare, parts, prepare, setPrepare, make,
    /** False for an "improved" file that would be the original, or nothing to prepare. */
    changes: prepare ? prepare.length > 0 : !improve || improve.fps > 0 || improve.height > 0 || speed < 1,
  }
}
export type DownloadChoices = ReturnType<typeof useDownloadChoices>

/** Which of *items* the server has already where they would go, by the name of
 *  the file about to be made, or prepared as asked; null until it says, or while off. */
export function useMadeAlready(items: DownloadItem[], make: Make | null, on: boolean): Set<string> | null {
  // By content: the items are built again on every render.
  const key = on && items.length ? JSON.stringify(items.map(i => ({ ...i, ...make }))) : ''
  const [found, setFound] = useState<{ key: string; names: Set<string> } | null>(null)
  useEffect(() => {
    if (!key) return
    let current = true
    checkDownloads(JSON.parse(key) as DownloadItem[]).then(
      names => { if (current) setFound({ key, names: new Set(names) }) },
      () => {}, // the server skips them by itself
    )
    return () => { current = false }
  }, [key])
  return key && found?.key === key ? found.names : null
}
