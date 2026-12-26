import { downloadedThumbUrl } from '../../api'
import { describe, isWatched, nextOf, type MediaItem } from '../../mediaItems'
import type { WatchEntry } from '../../watchState'
import MediaCard from '../MediaCard'

/** Laid over a finished card. */
export function WatchedMark() {
  return (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Watched"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
  )
}

/** One title: its poster, or a frame of the episode to watch next. */
export default function ItemCard({ item, watched, away, onOpen }: {
  item: MediaItem
  watched: Record<string, WatchEntry>
  /** Why it cannot play now; the card stays, greyed. */
  away?: string
  onOpen: () => void
}) {
  return (
    <MediaCard item={{
      key: item.key,
      title: item.name,
      subtitle: describe(item, watched),
      poster_url: item.poster || downloadedThumbUrl(nextOf(item, watched).episode.copies[0].file.path),
      wide: !item.poster,
      rating: item.rating || undefined,
      badge: isWatched(item, watched) ? <WatchedMark /> : undefined,
      away,
      onClick: onOpen,
    }} />
  )
}
