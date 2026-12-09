import type { CSSProperties } from 'react'
import type { SeasonCard, VideoInfo } from '../../api'
import { videoSeasonCard } from '../../api'
import { VideoThumb } from '../search/LinkCard'
import { FollowChip } from '../VideoGrid'
import Widget from './Widget'

interface Props {
  videos: VideoInfo[]
  style?: CSSProperties
  onPlay: (card: SeasonCard) => void
  onSeeAll: () => void
}

/** Three videos related to what was watched lately, from channels not
 *  followed yet, each with Follow (docs/SPEC-youtube-browsing.md §3.5). */
export default function YouTubeForYouWidget({ videos, style, onPlay, onSeeAll }: Props) {
  return (
    <Widget style={style} size="M" title="For you" sub="from YouTube" fit onOpen={onSeeAll} frame="f-chan">
      <ul className="grid grid-cols-3 gap-2.5 max-sm:flex max-sm:overflow-x-auto max-sm:no-scrollbar max-sm:snap-x">
        {videos.slice(0, 3).map(v => (
          <li key={v.page_url} className="min-w-0 max-sm:w-[172px] max-sm:shrink-0 max-sm:snap-start">
            <button type="button" onClick={() => onPlay(videoSeasonCard(v))} className="group w-full text-left">
              <VideoThumb info={v} className="w-full ring-1 ring-base-300 group-hover:ring-primary/70 transition" />
              <p className="mt-1.5 text-xs font-medium leading-tight line-clamp-2">{v.title}</p>
              <p className="mt-0.5 text-[11px] text-base-content/50 truncate">{v.channel}</p>
            </button>
            <FollowChip video={v} />
          </li>
        ))}
      </ul>
    </Widget>
  )
}
