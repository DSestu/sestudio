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
export function useDistinct(rows: RowSpec[], except = ''): RowSpec[] {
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

export const countOf = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`
