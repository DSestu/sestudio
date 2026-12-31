import { LISTEN_SOURCE, long } from '../../listen'
import type { PlayableEpisode } from '../../providers'
import type { WatchingItem } from '../../watchState'

// Label helpers for the Watching surfaces. Kept out of the component files so
// they can be shared between the detail row and the poster card without
// tripping the fast-refresh rule (component files may only export components).

export function episodeLabel(season: number, number: number): string {
  return `S${String(season).padStart(2, '0')}E${String(number).padStart(2, '0')}`
}

/** The line describing what to play next, reused as the action sheet's subtitle. */
export function watchingContext(item: WatchingItem): string {
  if (item.source === LISTEN_SOURCE) return item.isNextUp ? `Next: ${item.resume.title}` : item.resume.title
  if (item.isNextUp) return `Up next · ${episodeLabel(item.season, item.resume.number)}`
  if (item.season === 0) return item.resume.title || 'Film'
  return [episodeLabel(item.season, item.resume.number), item.resume.title]
    .filter(Boolean)
    .join(' · ')
}

/** The collection entry a Watching series stands for, for the save toggles. */
export function entryFor(item: WatchingItem) {
  return {
    series: item.series,
    season: item.season,
    label: item.series,
    poster_url: item.poster_url,
    page_url: item.page_url,
    lang: item.lang,
    source: item.source,
  }
}

/** What to play of it and how much is left: "S1 E1 · 33 min left", "S1 E2 · next up". */
export function goingDetail(item: WatchingItem): string {
  if (item.source === LISTEN_SOURCE) return item.resume.title
  const { number, position, duration } = item.resume
  const left = item.isNextUp ? 'next up' : duration > 0 ? `${long(duration - position)} left` : ''
  return [item.season > 0 && `S${item.season} E${number}`, left].filter(Boolean).join(' · ')
}

/** 0..1 of the episode it goes on with; none for one not started. */
export const goingProgress = ({ resume }: WatchingItem) =>
  resume.position > 0 && resume.duration > 0 ? resume.position / resume.duration : undefined

/** The episode it goes on with, as watch-state writes key off it. */
export function playableFor(item: WatchingItem): PlayableEpisode {
  return {
    number: item.resume.number,
    title: item.resume.title,
    embed_urls: {},
    series_name: item.series,
    season: item.season,
    poster_url: item.poster_url,
    page_url: item.page_url,
    lang: item.lang,
    source: item.source,
    file_key: item.file_key,
  }
}

/** Its picture. Some saved videos have no thumbnail; a YouTube one can always be
 *  rebuilt from its watch URL. */
export function artFor(item: WatchingItem): string {
  if (item.poster_url) return item.poster_url
  const id = item.source === 'youtube' && item.page_url.match(/[?&]v=([\w-]{6,})|youtu\.be\/([\w-]{6,})/)
  return id ? `https://i.ytimg.com/vi/${id[1] ?? id[2]}/hqdefault.jpg` : ''
}
