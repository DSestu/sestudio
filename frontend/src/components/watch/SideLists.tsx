import type { VideoInfo } from '../../api'
import { timeAgo } from '../../notifications'

/** Video rows for the watch page's side lists: thumbnail, title, age, and a
 *  Following tag on channels already followed when *followed* is given. */
export function VideoRows({ videos, onOpen, followed, channel = false }: {
  videos: VideoInfo[]
  onOpen: (v: VideoInfo) => void
  followed?: Set<string>
  /** Name each video's channel (related lists mix channels). */
  channel?: boolean
}) {
  return (
    <ul className="flex flex-col gap-2.5">
      {videos.map(v => (
        <li key={v.page_url}>
          <button type="button" onClick={() => onOpen(v)} className="flex gap-2.5 items-start text-left w-full group">
            {v.thumbnail ? (
              <img src={v.thumbnail} alt="" loading="lazy" className="w-30 aspect-video rounded-md object-cover shrink-0 bg-base-300" />
            ) : (
              <div className="w-30 aspect-video rounded-md shrink-0 bg-base-300" />
            )}
            <span className="min-w-0 text-xs leading-snug">
              <span className="block line-clamp-2 group-hover:text-primary">{v.title}</span>
              {channel && v.channel && (
                <span className="flex items-center gap-1.5 text-[11px] text-base-content/55">
                  <span className="truncate">{v.channel}</span>
                  {followed?.has(v.channel_url) && <span className="shrink-0 rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary">Following</span>}
                </span>
              )}
              {v.timestamp > 0 && <span className="text-[11px] text-base-content/45">{timeAgo(v.timestamp)}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
