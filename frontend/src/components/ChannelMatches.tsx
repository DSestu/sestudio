import { useEffect, useState } from 'react'
import type { ChannelHit } from '../api'
import { searchChannels } from '../api'
import { channelHref } from '../videoLinks'
import { useWatchers } from '../watchers'
import FollowButton from './FollowButton'
import SourceIcon from './SourceIcon'

const LIMIT = 6
const PHONE_LIMIT = 2

interface Match {
  url: string
  source: string
  name: string
  avatar: string
  followed: boolean
}

/**
 * Channels named like the query (docs/SPEC-youtube-browsing.md §3.4): followed
 * ones first and at once, then Twitch and YouTube hits not followed yet, each
 * with Follow. Up to six; two on a phone with "N more". Hidden when none match.
 */
export default function ChannelMatches({ query, headingLevel: H = 'h3' }: { query: string; headingLevel?: 'h2' | 'h3' }) {
  const follows = useWatchers().filter(w => w.kind === 'channel')
  const [hits, setHits] = useState<{ query: string; hits: ChannelHit[] } | null>(null)
  // Unfolded on phones for this query only.
  const [allFor, setAllFor] = useState('')
  const all = allFor === query

  useEffect(() => {
    let alive = true
    // A site whose search fails just adds nothing: the followed ones still stand.
    Promise.all((['twitch', 'youtube'] as const).map(s => searchChannels(query, s).catch(() => [])))
      .then(([tw, yt]) => { if (alive) setHits({ query, hits: [...tw, ...yt] }) })
    return () => { alive = false }
  }, [query])

  const q = query.trim().toLowerCase()
  const followedUrls = new Set(follows.map(w => String(w.config.channel_url ?? '')))
  const matches: Match[] = [
    ...follows
      .filter(w => String(w.config.name || w.label).toLowerCase().includes(q))
      .map(w => ({
        url: String(w.config.channel_url ?? ''),
        source: String(w.config.source ?? ''),
        name: String(w.config.name || w.label),
        avatar: String(w.config.avatar ?? ''),
        followed: true,
      })),
    ...(hits?.query === query ? hits.hits : [])
      .filter(h => !followedUrls.has(h.url))
      .map(h => ({ url: h.url, source: h.source, name: h.name, avatar: h.avatar, followed: false })),
  ].slice(0, LIMIT)
  const loading = hits?.query !== query

  if (!matches.length && !loading) return null
  const extra = matches.length - PHONE_LIMIT
  return (
    <section aria-labelledby="channel-matches" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2">
        <H id="channel-matches" className="text-lg font-semibold tracking-tight">Channels</H>
        {matches.length > 0 && <span className="text-sm text-base-content/50 tabular-nums">{matches.length}</span>}
        {matches.some(m => m.followed) && <span className="text-xs text-base-content/50 max-sm:hidden">Followed first</span>}
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2" aria-busy={loading}>
        {matches.map((m, i) => {
          const site = m.source === 'twitch' ? 'Twitch' : 'YouTube'
          return (
            <li key={m.url} className={`flex items-center gap-3 rounded-box border border-base-300 px-3 py-2 ${!all && i >= PHONE_LIMIT ? 'max-sm:hidden' : ''}`}>
              <a href={channelHref(m.url, m.source)} className="flex min-w-0 flex-1 items-center gap-3 group">
                {m.avatar
                  ? <img src={m.avatar} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                  : <span className="block h-10 w-10 shrink-0 rounded-full bg-base-300" />}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium group-hover:underline">{m.name}</span>
                  <span className="flex items-center gap-1.5 text-xs text-base-content/50">
                    <SourceIcon id={m.source} label={site} className="w-3.5 h-3.5" />
                    {m.followed ? 'Following' : site}
                  </span>
                </span>
              </a>
              {!m.followed && <FollowButton channel={m} />}
            </li>
          )
        })}
        {loading && Array.from({ length: matches.length ? 1 : 2 }, (_, i) => (
          <li key={`wait${i}`} className="h-14 rounded-box bg-base-300 animate-pulse motion-reduce:animate-none" />
        ))}
      </ul>
      {!all && extra > 0 && (
        <button type="button" onClick={() => setAllFor(query)} className="sm:hidden btn btn-ghost btn-sm self-start">
          {extra} more ›
        </button>
      )}
    </section>
  )
}
