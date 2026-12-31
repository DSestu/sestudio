import type { VideoInfo } from './api'
import { useHiddenVideos } from './creatorsPrefs'
import { videoId } from './videoSeries'

// What the rows of Discover, a channel and a video hold
// (docs/SPEC-youtube-explore.md §2.1); components/explore/ExploreRow.tsx draws them.

/** Cards in a row: four on desktop, the rest by sliding on phones. */
export const IN_ROW = 10

export interface RowSpec {
  id: string
  title: string
  /** Why these are here. */
  reason?: string
  /** Null while they load. */
  videos: VideoInfo[] | null
  /** Same channel throughout: no need to name it. */
  oneChannel?: boolean
  /** Channels not followed: Follow instead of the age. */
  follow?: boolean
  isNew?: (v: VideoInfo) => boolean
  onSeeAll: () => void
}

/** The rows of a page without the hidden videos, each video in the first row that has it. */
export function useDistinct<T extends { videos: VideoInfo[] | null }>(rows: T[], except = ''): T[] {
  const hidden = useHiddenVideos()
  const taken = new Set([...hidden, except].filter(Boolean).map(videoId))
  return rows.map(row => ({
    ...row,
    videos: row.videos && row.videos.filter(v => {
      const id = videoId(v.page_url)
      return !taken.has(id) && taken.add(id)
    }),
  }))
}

/** *videos* without the hidden ones. */
export function useVisible(videos: VideoInfo[] | null): VideoInfo[] | null {
  const hidden = new Set(useHiddenVideos().map(videoId))
  return videos && videos.filter(v => !hidden.has(videoId(v.page_url)))
}

/** The colour of each reason to offer a video, on its label and its chip. */
export const WHY = {
  like: 'bg-why-like text-why-like-ink',
  game: 'bg-why-game text-why-game-ink',
  classic: 'bg-why-classic text-why-classic-ink',
  new: 'bg-why-new text-why-new-ink',
}

/** One reason a video is offered beside the player: a chip there, and the label of its videos in the mixed list. */
export interface Group {
  id: string
  title: string
  label: string
  tone: keyof typeof WHY
  /** Null while they load. */
  videos: VideoInfo[] | null
  /** Channels not followed: offer to. */
  follow?: boolean
}

export interface Mixed {
  key: string
  group: Group
  /** Null holds the place of one still loading, so that nothing moves when it comes. */
  video: VideoInfo | null
}

/** The first video of each group, then the second of each, up to a row's worth. */
export function mix(groups: Group[]): Mixed[] {
  return Array.from({ length: IN_ROW }, (_, i) => groups.flatMap(group => {
    const video = group.videos ? group.videos[i] : null
    return video === undefined ? [] : [{ key: video?.page_url ?? `${group.id}${i}`, group, video }]
  })).flat()
}

export const countOf = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`
