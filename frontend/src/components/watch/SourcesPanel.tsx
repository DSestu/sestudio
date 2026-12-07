import { useState } from 'react'
import { siteLink } from '../../api'
import type { ProviderStatus } from '../../providers'
import type { SourceListing } from '../../useSourceListings'
import { isOtherTitle, sameName } from '../../titleMatch'

interface Props {
  listings: SourceListing[]
  /** Episode the rows describe; null for a film or before one is picked. */
  episodeNumber: number | null
  /** "S1 · E04", or null for a film. */
  episodeLabel: string | null
  /** The language the pill is on: the list shows where to watch it. */
  lang: string
  /** The open title's name, to spot a listing that is another title. */
  seriesName: string
  /** Still looking for listings on other sites. */
  loading: boolean
  /** Hosts of the open listing, in the order they are probed. */
  currentHosts: string[]
  hostStatus: Record<string, ProviderStatus>
  activeHost: string | null
  /** The source on screen failed: nothing is playing. */
  failed: boolean
  /** Why it failed, when the player said. */
  failure: string | null
  /** Pick another host on the open listing. */
  onSelectHost: (host: string) => void
  /** Move to another site's listing. */
  onSelectSource: (listing: SourceListing) => void
  /** Probe the open listing's hosts again, the failed ones included. */
  onRetryHosts: () => void
  /** What is on disk for this episode. */
  downloaded: {
    poster_url: string
    summary: string
    /** A file stored under this language. */
    has: boolean
    /** A file outside any language folder: its language is not known. */
    unknown: boolean
  } | null
  /** The video is coming from disk. */
  downloadedActive: boolean
  /** The file playing is the one whose language is not known. */
  unknownActive: boolean
  onPlayDownloaded: () => void
  onPlayUnknown: () => void
}

const Chevron = ({ up }: { up: boolean }) => (
  <svg className={`w-4 h-4 text-base-content/45 transition-transform duration-150 ${up ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
)
const PlayIcon = ({ className = 'w-3 h-3' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
)
const Poster = ({ url }: { url: string }) => url
  ? <img src={url} alt="" loading="lazy" className="w-[30px] h-[45px] object-cover rounded shrink-0" />
  : (
    <span className="w-[30px] h-[45px] rounded bg-base-300 shrink-0 grid place-items-center text-base-content/45">
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M4 9v6M8 6v12M12 9v6M16 4v16M20 9v6" /></svg>
    </span>
  )

/**
 * Where to watch the language the pill is on, one row per source.
 *
 * Language is the pill's job; this panel is only about sources. What plays comes
 * first, then every other source that has this language, each with its hosts.
 * The quick fixes live in the rows: a failed host offers the next one inside its
 * own row, and the first site you could stream from says so in its subtitle.
 * A file with no language folder is not filed under any language: it sits in a
 * block of its own above the list, whatever the pill is on.
 */
export default function SourcesPanel({
  listings, episodeNumber, episodeLabel, lang, seriesName, loading,
  currentHosts, hostStatus, activeHost, failed, failure,
  onSelectHost, onSelectSource, onRetryHosts,
  downloaded, downloadedActive, unknownActive, onPlayDownloaded, onPlayUnknown,
}: Props) {
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const [showOther, setShowOther] = useState(false)
  if (!listings.length && !downloaded) return null

  const L = lang.toUpperCase()
  const open = listings.find(l => l.current)
  const keyOf = (l: SourceListing) => `${l.source}|${l.page_url}`
  // Per episode when the site said so, else what the listing has at all: no
  // entry means unknown, not none (a film, or a site that can't answer per episode).
  const langsOf = (l: SourceListing) =>
    (episodeNumber !== null && l.epLangs[episodeNumber]) || l.langs
  const other = (l: SourceListing) => !l.current && isOtherTitle(
    l.series_name, l.year, seriesName, open?.year ?? 0,
    listings.some(o => o !== l && o.source === l.source && sameName(o.series_name, seriesName)),
  )
  // Two listings from one site are told apart by their own title.
  const nameOf = (l: SourceListing) =>
    listings.some(o => o !== l && o.label === l.label) ? `${l.label} · ${l.series_name}` : l.label
  const hostsOf = (l: SourceListing) => (l.current && currentHosts.length
    ? currentHosts
    : episodeNumber !== null ? (l.hosts[episodeNumber] ?? []) : [])
  const live = (l: SourceListing) => hostsOf(l).filter(h => !l.current || hostStatus[h] !== 'failed')

  const ready = listings.filter(l => !l.loading && !l.failed)
  const rows = ready.filter(l => !other(l) && langsOf(l).includes(lang))
    .sort((a, b) => Number(b.current) - Number(a.current))
  const playingSite = open && !downloadedActive ? open : null
  const firstStream = rows.find(l => l !== playingSite)
  const missing = [
    ...(downloaded && !downloaded.has && !downloaded.unknown ? ['On disk'] : []),
    ...ready.filter(l => !other(l) && !langsOf(l).includes(lang)).map(nameOf),
  ]
  const checking = listings.filter(l => l.loading).map(nameOf)
  const unreachable = listings.filter(l => l.failed).map(nameOf)
  const folders = [...new Set(listings.flatMap(l => l.langs))].map(c => c.toUpperCase())
  if (!folders.length) folders.push('language')
  const others = ready.filter(l => other(l) && langsOf(l).includes(lang))

  const chips = (l: SourceListing) => {
    const hosts = live(l)
    const dead = l.current ? hostsOf(l).filter(h => hostStatus[h] === 'failed') : []
    return (
      <>
        {hosts.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2 ml-[42px]">
            {hosts.map(h => {
              const st = l.current ? hostStatus[h] ?? 'idle' : 'idle'
              const on = l.current && !downloadedActive && !failed && h === activeHost
              return (
                <button
                  key={h}
                  type="button"
                  aria-pressed={on}
                  disabled={st === 'loading'}
                  onClick={() => (l.current ? onSelectHost(h) : onSelectSource(l))}
                  title={st === 'ok' ? `${h} plays` : `${h}, not tried yet`}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12.5px] transition-colors duration-150 ${
                    on ? 'bg-primary text-primary-content font-semibold' : 'bg-white/6 hover:bg-white/11'
                  }`}
                >
                  {on ? <PlayIcon />
                    : st === 'loading' ? <span className="loading loading-spinner w-3" />
                    : <span className={`w-[7px] h-[7px] rounded-full ${st === 'ok' ? 'bg-success' : 'ring-[1.5px] ring-inset ring-base-content/45'}`} />}
                  {h}
                </button>
              )
            })}
          </div>
        )}
        {dead.length > 0 && (
          <p className="mt-1.5 ml-[42px] text-xs text-base-content/45">
            {dead.join(', ')} didn't play ·{' '}
            <button type="button" onClick={onRetryHosts} className="text-base-content/62 underline underline-offset-3 hover:text-base-content">try again</button>
          </p>
        )}
      </>
    )
  }

  const siteRow = (l: SourceListing, dim = false) => {
    const key = keyOf(l)
    const on = l === playingSite && !failed
    const failedHere = l.current && failed && !downloadedActive
    const isOpen = !(folded[key] ?? !(l === playingSite || l === firstStream || failedHere || dim))
    const hosts = live(l)
    const next = failedHere ? hosts.find(h => hostStatus[h] === 'ok') ?? hosts.find(h => hostStatus[h] !== 'loading') : undefined
    const best = l.current ? hosts.find(h => hostStatus[h] === 'ok') : undefined
    const sub = failedHere
      ? <small className="block text-xs text-error truncate">{activeHost && hostStatus[activeHost] === 'failed' ? `${activeHost} didn't play` : 'No host played'}{failure ? `: ${failure}` : ''}</small>
      : l === firstStream && downloadedActive
        ? <small className="block text-xs text-primary">Stream instead · {best ? `${best} plays` : `${hosts.length} hosts`}</small>
        : <small className="block text-xs text-base-content/62 truncate">{[l.series_name, l.year || null, `${hosts.length} hosts`].filter(Boolean).join(' · ')}</small>
    return (
      <div key={key} className={`rounded-xl px-2 py-2.5 mt-1 ${on ? 'bg-primary/11' : ''} ${dim ? 'opacity-60' : ''}`}>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isOpen}
          onClick={() => setFolded(f => ({ ...f, [key]: isOpen }))}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFolded(f => ({ ...f, [key]: isOpen })) } }}
          className="flex items-center gap-3 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Poster url={l.poster_url} />
          <div className="min-w-0 leading-tight">
            <b className="block font-medium text-sm">
              {on && <span className="text-primary">Playing · </span>}
              {l.label}
              {dim && <span className="ml-1.5 text-[11px] font-semibold text-warning">other title?</span>}
            </b>
            {sub}
          </div>
          <span className="ml-auto"><Chevron up={isOpen} /></span>
        </div>
        {next && (
          <button
            type="button"
            onClick={() => onSelectHost(next)}
            className="flex items-center gap-2.5 w-[calc(100%-42px)] ml-[42px] mt-2.5 px-3 py-2 rounded-[10px] text-left text-[13px] bg-primary/15 hover:bg-primary/22 ring-1 ring-inset ring-primary/45 transition-colors"
          >
            <PlayIcon />
            <span>Try <b className="font-semibold">{next}</b>{hostStatus[next] === 'ok' ? ' · it plays' : ''}</span>
            <span className="ml-auto flex items-center gap-1 font-semibold text-primary">
              Play
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </span>
          </button>
        )}
        {isOpen && (
          <>
            {chips(l)}
            {l.page_url && (
              <a
                href={siteLink(l.source, l.page_url)}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={`Open on ${l.label} (opens in a new tab)`}
                className="inline-flex items-center gap-1.5 mt-2 ml-[42px] text-xs text-base-content/45 hover:text-base-content"
              >
                Open on {l.label}
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 5h6v6M19 5l-8 8M10 5H5v14h14v-5" /></svg>
              </a>
            )}
          </>
        )}
      </div>
    )
  }

  // The copy on disk: no hosts, so the whole row is the play button.
  const diskRow = (unknown: boolean) => {
    if (!downloaded) return null
    const on = downloadedActive && unknown === unknownActive
    const sub = unknown
      ? (on ? 'Language unknown' : 'Play it · language unknown')
      : (on ? 'Playing your download' : 'Play your download · no host needed')
    return (
      <div className={`rounded-xl ${unknown ? '' : 'mt-1'} ${on ? 'bg-primary/11' : ''}`}>
        <button
          type="button"
          disabled={on}
          aria-current={on || undefined}
          onClick={unknown ? onPlayUnknown : onPlayDownloaded}
          className="flex items-center gap-3 w-full px-2 py-2.5 text-left rounded-xl disabled:cursor-default"
        >
          <Poster url={downloaded.poster_url} />
          <div className="min-w-0 leading-tight">
            <b className="block font-medium text-sm">
              {on && <span className="text-primary">Playing · </span>}
              {unknown ? 'Local file' : 'On disk'}
            </b>
            <small className={`block text-xs ${on ? 'text-base-content/62' : 'text-primary'}`}>{sub}</small>
          </div>
          <span className="ml-auto flex items-center gap-2">
            {unknown && (
              <span title="Not in a language folder" className="w-[22px] h-[22px] rounded-md grid place-items-center text-xs font-bold bg-white/8 text-base-content/62">?</span>
            )}
            {!on && <span className="text-primary"><PlayIcon /></span>}
          </span>
        </button>
      </div>
    )
  }

  // What plays first, then the disk, then the other sites.
  const ordered: ('disk' | SourceListing)[] = [
    ...(playingSite && rows.includes(playingSite) ? [playingSite] : []),
    ...(downloaded?.has ? ['disk' as const] : []),
    ...rows.filter(l => l !== playingSite),
  ]

  const heading = (text: string, ep = true) => (
    <div className="flex items-center gap-2 px-2 pt-1 pb-0.5">
      <h2 className="text-sm font-semibold tracking-tight">{text}</h2>
      {ep && episodeLabel && <span className="ml-auto text-xs text-base-content/45">{episodeLabel}</span>}
    </div>
  )

  return (
    <div className="flex flex-col">
      {downloaded?.unknown ? (
        <>
          {heading('On this machine')}
          <div className="mt-1 mb-0.5 p-0.5 rounded-[14px] border border-dashed border-white/16">{diskRow(true)}</div>
          <p className="mx-2 mt-1.5 text-xs leading-normal text-base-content/45">
            Not in a {folders.join(' or ')} folder, so its language isn't known. It stays here whichever language the pill is on.
          </p>
          <div className="pt-3">{heading(`Or stream ${L}`, false)}</div>
        </>
      ) : heading(`Watch ${L} from`)}

      {ordered.map(r => (r === 'disk' ? <div key="disk">{diskRow(false)}</div> : siteRow(r)))}

      {missing.length > 0 && (
        <p className="mx-2 mt-2 text-xs leading-normal text-base-content/45">
          No {L} on {missing.map((m, i) => <span key={m}>{i > 0 && ', '}<s className="text-base-content/62">{m}</s></span>)}.
        </p>
      )}
      {(loading || checking.length > 0) && (
        <p className="mx-2 mt-2 flex items-center gap-2 text-xs text-base-content/45">
          <span className="loading loading-spinner w-3" />
          Still checking {checking.length ? checking.join(', ') : 'other sites'}…
        </p>
      )}
      {unreachable.length > 0 && (
        <p className="mx-2 mt-2 text-xs text-base-content/45">Couldn't reach {unreachable.join(', ')}.</p>
      )}
      {others.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showOther}
            onClick={() => setShowOther(s => !s)}
            className="flex items-center justify-between gap-3 w-full mt-2 px-2 pt-2.5 pb-1 min-h-10 border-t border-white/7 text-xs text-left text-base-content/45 hover:text-base-content/62"
          >
            <span>
              <span className="font-semibold text-warning">Not this title?</span>{' '}
              {others.map(l => `${l.label} also matched “${l.series_name}”${l.year ? ` (${l.year})` : ''}`).join(' · ')}
            </span>
            <span>{showOther ? 'hide' : 'show'}</span>
          </button>
          {showOther && others.map(l => siteRow(l, true))}
        </>
      )}
    </div>
  )
}
