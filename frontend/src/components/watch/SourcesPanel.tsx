import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { siteLink } from '../../api'
import { animate, EASE_IN, reducedMotion } from '../../motion'
import { DOWNLOADED_PROVIDER, type ProviderStatus } from '../../providers'
import type { SourceListing } from '../../useSourceListings'
import { rivalId } from '../../sourceRace'
import { isOtherListing } from '../../titleMatch'
import Roll from './Roll'

/** A language family the toggle offers: VF, or VOST. */
export interface LangCat { id: string; label: string; available: boolean }

interface Props {
  listings: SourceListing[]
  /** Episode the rows describe; null for a film or before one is picked. */
  episodeNumber: number | null
  /** The language streams are listed for. */
  lang: string
  /** The language families, and the one `lang` belongs to. */
  cats: LangCat[]
  cat: string | null
  onCat: (id: string) => void
  /** The open title's name, to spot a listing that is another title. */
  seriesName: string
  /** Still looking for listings on other sites. */
  loading: boolean
  /** Hosts of the open listing, in the order they are probed. */
  currentHosts: string[]
  /** By name for the open listing's hosts, by `rivalId` for another's. */
  hostStatus: Record<string, ProviderStatus>
  activeHost: string | null
  /** Nothing is left to play. */
  failed: boolean
  /** Why it failed, when the player said. */
  failure: string | null
  /** The host that stopped while playing, and the one taking over after a countdown. */
  lost: string | null
  next: string | null
  /** The one that stopped, as in `hostStatus`. */
  lostHost: string | null
  onCancelNext: () => void
  /** Play a host that was tried, on any listing. */
  onSelectHost: (host: string) => void
  /** Move to another site's listing. */
  onSelectSource: (listing: SourceListing) => void
  /** Probe the open listing's hosts again, the failed ones included. */
  onRetryHosts: () => void
  /** The video is coming from disk. */
  downloadedActive: boolean
}

type ChipState = 'playing' | 'ok' | 'idle' | 'loading' | 'failed'

const Chevron = () => (
  <svg className="chev w-[13px] h-[13px] ml-auto shrink-0 text-base-content/62 transition-transform duration-[180ms] ease-[var(--ease-smooth)] motion-reduce:transition-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
)
const PlayIcon = ({ className = 'w-[11px] h-[11px]' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
)
const Dot = ({ st, size = 'w-[7px] h-[7px]' }: { st: ChipState; size?: string }) => (
  <span className={`${size} shrink-0 rounded-full transition-[background-color,box-shadow] duration-[180ms] ${
    st === 'playing' || st === 'ok' ? 'bg-success'
      : st === 'failed' ? 'bg-error'
      : 'ring-[1.5px] ring-inset ring-base-content/45'
  }`} />
)

/** Runs `fn` when `value` changes after the first render, with the old value. */
function useChange<T>(value: T, fn: (prev: T) => void) {
  const prev = useRef(value)
  useLayoutEffect(() => {
    if (prev.current !== value) fn(prev.current)
    prev.current = value
  })
}

/**
 * One host. Picked, it dips (160ms), then fills with blue from left to right
 * (260ms) while the chip it replaces lets go of its colour (200ms). Failed, a
 * red line is drawn through it (220ms).
 */
function Chip({ host, st, onPick, title }: { host: string; st: ChipState; onPick: () => void; title: string }) {
  const btn = useRef<HTMLButtonElement>(null)
  const fill = useRef<HTMLSpanElement>(null)
  const strike = useRef<HTMLSpanElement>(null)
  useChange(st, prev => {
    if (st === 'playing' && prev !== 'playing') {
      if (!animate(fill.current, [{ clipPath: 'inset(0 100% 0 0 round 99px)' }, { clipPath: 'inset(0 0 0 0 round 99px)' }], 180)) {
        animate(fill.current, [{ opacity: 0 }, { opacity: 1 }], 180)
      }
    }
    if (st === 'failed' && prev !== 'failed') {
      animate(strike.current, [{ transform: 'scaleX(0)', opacity: reducedMotion() ? 0 : 1 }, { transform: 'scaleX(1)', opacity: 1 }], 180)
    }
  })
  const on = st === 'playing'
  return (
    <button
      ref={btn}
      type="button"
      aria-pressed={on}
      disabled={st === 'loading'}
      title={title}
      onClick={() => { animate(btn.current, [{ transform: 'scale(1)' }, { transform: 'scale(.94)' }, { transform: 'scale(1)' }], 160); onPick() }}
      className={`relative inline-flex items-center gap-1.5 h-[30px] px-[11px] rounded-full text-[12.5px] transition-[background-color,color] duration-[180ms] ${
        on ? 'text-primary-content font-semibold'
          : st === 'failed' ? 'bg-white/6 text-base-content/45 hover:bg-white/11'
          : 'bg-white/6 hover:bg-white/11'
      }`}
    >
      {on && <span ref={fill} aria-hidden="true" className="absolute inset-0 rounded-full bg-primary" />}
      <span className="relative inline-flex items-center gap-1.5">
        {on ? <PlayIcon />
          : st === 'loading' ? <span className="loading loading-spinner w-[9px]" />
          : <Dot st={st} />}
        {host}
      </span>
      {st === 'failed' && (
        <span ref={strike} aria-hidden="true" className="absolute left-[22px] right-[10px] top-1/2 h-[1.5px] -mt-[.75px] bg-error origin-left" />
      )}
    </button>
  )
}

/**
 * A site: its name, a status dot per host and one line on what it is doing;
 * opened, its hosts as chips. Opening uncovers the body top-down (grid rows and
 * clip-path, 260ms, content settling 6px) and tints the row; closing is 180ms.
 */
function SiteRow({ name, warn, tone, sub, subKey, hosts, defaultOpen, link }: {
  name: string
  warn: boolean
  tone: 'on' | 'bad' | null
  sub: ReactNode
  subKey: string
  hosts: { host: string; st: ChipState; onPick: () => void; title: string }[]
  defaultOpen: boolean
  link: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const body = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const closing = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(closing.current), [])
  const toggle = () => {
    clearTimeout(closing.current)
    if (!open) {
      setOpen(true)
      animate(body.current, [{ gridTemplateRows: '0fr' }, { gridTemplateRows: '1fr' }], 180)
      animate(inner.current, [
        { clipPath: 'inset(0 0 100% 0)', transform: 'translateY(-6px)', opacity: reducedMotion() ? 0 : 1 },
        { clipPath: 'inset(0 0 0 0)', transform: 'none', opacity: 1 },
      ], 180)
      return
    }
    animate(inner.current, [
      { clipPath: 'inset(0 0 0 0)', opacity: 1 },
      { clipPath: 'inset(0 0 100% 0)', opacity: reducedMotion() ? 0 : 1 },
    ], 180, { ease: EASE_IN, fill: 'forwards' })
    animate(body.current, [{ gridTemplateRows: '1fr' }, { gridTemplateRows: '0fr' }], 180, { ease: EASE_IN, fill: 'forwards' })
    closing.current = window.setTimeout(() => {
      setOpen(false)
      for (const el of [body.current, inner.current]) el?.getAnimations().forEach(a => a.cancel())
    }, 190)
  }
  return (
    <div className={`acc rounded-xl py-0.5 transition-colors duration-[180ms] ${
      tone === 'on' ? 'bg-primary/10' : tone === 'bad' ? 'bg-error/9' : open ? 'bg-white/4' : ''
    } ${open ? 'open [&_.chev]:rotate-180' : ''} ${warn ? 'opacity-60' : ''}`}>
      <button type="button" aria-expanded={open} onClick={toggle} className="flex items-center gap-2.5 w-full px-2.5 py-[9px] text-left rounded-xl focus-visible:outline-2 focus-visible:outline-primary">
        <span className="min-w-0 flex-1">
          <b className="text-sm font-semibold">{name}</b>
          {warn && <span className="ml-1.5 text-[11px] font-semibold text-warning">other title?</span>}
          {hosts.length > 0 && (
            <span className="inline-flex gap-[3px] ml-2 align-[1px]">
              {hosts.map(h => <Dot key={h.host} st={h.st} size="w-[6px] h-[6px]" />)}
            </span>
          )}
          <Roll k={subKey} mode="roll" className="text-xs text-base-content/45 mt-px">{sub}</Roll>
        </span>
        <Chevron />
      </button>
      <div ref={body} className={`grid ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`} inert={!open}>
        <div ref={inner} className="overflow-hidden min-h-0">
          {hosts.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mx-2.5 mb-2 pt-0.5">
              {hosts.map(h => <Chip key={h.host} {...h} />)}
            </div>
          )}
          {link}
        </div>
      </div>
    </div>
  )
}

/**
 * Says which host failed and counts down to the next one, with a bar filling
 * under it (2.4s, linear, kept under reduced motion: it carries the timing).
 * Opens and closes with grid rows (180ms).
 */
function NextUp({ lost, next, onCancel }: { lost: string | null; next: string | null; onCancel: () => void }) {
  const open = !!(lost && next)
  const [shown, setShown] = useState(open ? { lost, next } : null)
  if (open && (shown?.lost !== lost || shown?.next !== next)) setShown({ lost, next })
  const [n, setN] = useState(3)
  const [counting, setCounting] = useState<string | null>(null)
  const key = open ? `${lost}>${next}` : null
  if (key !== counting) { setCounting(key); setN(3) }
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!key) return
    const t = window.setInterval(() => setN(x => Math.max(1, x - 1)), 800)
    return () => clearInterval(t)
  }, [key])
  useChange(open, () => {
    if (open) {
      animate(wrap.current, [{ gridTemplateRows: '0fr', opacity: 0 }, { gridTemplateRows: '1fr', opacity: 1 }], 180)
      return
    }
    animate(wrap.current, [{ gridTemplateRows: '1fr', opacity: 1 }, { gridTemplateRows: '0fr', opacity: 0 }], 180, { ease: EASE_IN, fill: 'forwards' })
    window.setTimeout(() => { setShown(null); wrap.current?.getAnimations().forEach(a => a.cancel()) }, 190)
  })
  if (!shown) return <div ref={wrap} />
  return (
    <div ref={wrap} className="grid grid-rows-[1fr]">
      <div className="overflow-hidden min-h-0">
        <div role="status" className="relative overflow-hidden flex items-center gap-2.5 mx-1 mt-1.5 mb-1 px-3 py-[9px] rounded-[10px] text-[13px] bg-primary/15 ring-1 ring-inset ring-primary/45">
          <PlayIcon className="w-4 h-4 shrink-0" />
          <span className="min-w-0">
            {shown.lost} didn't play · trying <b className="font-semibold">{shown.next}</b> in <b className="font-semibold tabular-nums">{n}</b> s
          </span>
          <button type="button" onClick={onCancel} className="ml-auto font-semibold text-base-content/62 hover:text-base-content">Cancel</button>
          {open && <span key={key} aria-hidden="true" className="absolute left-0 bottom-0 h-0.5 w-full bg-primary origin-left animate-[count-bar_2400ms_linear_both]" />}
        </div>
      </div>
    </div>
  )
}

/**
 * The Online half of the sources: where to stream the language picked, one
 * site per row. The playing site comes first and open, its hosts as chips;
 * the others fold to their name and a dot per host. A host that stops is
 * struck through and the next one takes over after a short countdown.
 */
export default function SourcesPanel({
  listings, episodeNumber, lang, cats, cat, onCat, seriesName, loading,
  currentHosts, hostStatus, activeHost, failed, failure, lost, next, lostHost, onCancelNext,
  onSelectHost, onSelectSource, onRetryHosts, downloadedActive,
}: Props) {
  const [showOther, setShowOther] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const ghostHost = useRef<HTMLDivElement>(null)
  const pending = useRef<{ node: Node; h0: number } | null>(null)

  // VF ↔ VOST: the old list fades out (120ms) over the new one fading in
  // (180ms) while the list eases to its new height.
  useLayoutEffect(() => {
    const p = pending.current
    const el = list.current
    pending.current = null
    if (!p || !el || !ghostHost.current) return
    const ghost = p.node as HTMLElement
    ghostHost.current.append(ghost)
    const h1 = el.offsetHeight
    el.style.overflow = 'hidden'
    const grow = animate(el, [{ height: `${p.h0}px` }, { height: `${h1}px` }], 180)
    const t = window.setTimeout(() => { el.style.overflow = '' }, grow ? 180 : 0)
    animate(ghost, [{ opacity: 1 }, { opacity: 0 }], 120, { ease: EASE_IN, fill: 'forwards' })
    const gone = window.setTimeout(() => ghost.remove(), 120)
    for (const r of el.children) animate(r, [{ opacity: .4 }, { opacity: 1 }], 180)
    return () => { clearTimeout(t); clearTimeout(gone); ghost.remove() }
  }, [lang])
  const pickCat = (id: string) => {
    if (id === cat) return
    if (list.current) pending.current = { node: list.current.cloneNode(true), h0: list.current.offsetHeight }
    onCat(id)
  }

  const catLabel = cats.find(c => c.id === cat)?.label ?? lang.toUpperCase()
  const keyOf = (l: SourceListing) => `${l.source}|${l.page_url}`
  // Per episode when the site said so, else what the listing has at all: no
  // entry means unknown, not none (a film, or a site that can't answer per episode).
  const langsOf = (l: SourceListing) =>
    (episodeNumber !== null && l.epLangs[episodeNumber]) || l.langs
  const other = (l: SourceListing) => isOtherListing(l, listings, seriesName)
  // Two listings from one site are told apart by their own title.
  const nameOf = (l: SourceListing) =>
    listings.some(o => o !== l && o.label === l.label) ? `${l.label} · ${l.series_name}` : l.label
  const hostsOf = (l: SourceListing) => (l.current && currentHosts.length
    ? currentHosts
    : episodeNumber !== null ? (l.hosts[episodeNumber] ?? []) : [])

  const ready = listings.filter(l => !l.loading && !l.failed)
  const rows = ready.filter(l => !other(l) && langsOf(l).includes(lang))
    .sort((a, b) => Number(b.current) - Number(a.current))
  const missing = ready.filter(l => !other(l) && !langsOf(l).includes(lang)).map(nameOf)
  const checking = listings.filter(l => l.loading).map(nameOf)
  const unreachable = listings.filter(l => l.failed).map(nameOf)
  const others = ready.filter(l => other(l) && langsOf(l).includes(lang))

  const siteRow = (l: SourceListing, warn = false) => {
    const hosts = hostsOf(l)
    const idOf = (h: string) => (l.current ? h : rivalId(l, h))
    const playing = !downloadedActive && !failed
      ? hosts.find(h => idOf(h) === activeHost && hostStatus[idOf(h)] !== 'failed') ?? null : null
    const stopped = !downloadedActive && (lost
      // The copy on disk is no site's: the open one says it stopped.
      ? hosts.find(h => idOf(h) === lostHost) ?? (l.current && lostHost === DOWNLOADED_PROVIDER ? lost : null)
      : failed ? hosts.find(h => idOf(h) === activeHost) : null)
    const stOf = (h: string): ChipState => (h === playing ? 'playing' : hostStatus[idOf(h)] ?? 'idle')
    const subText = stopped
      ? `${stopped} didn't play`
      : l.current && failed && !downloadedActive ? 'No host played'
      : playing ? `Playing · ${playing}`
      : `${hosts.length} ${hosts.length === 1 ? 'host' : 'hosts'}`
    const tone = stopped || (l.current && failed && !downloadedActive) ? 'bad' : playing ? 'on' : null
    return (
      <SiteRow
        key={keyOf(l)}
        name={nameOf(l)}
        warn={warn}
        tone={tone}
        subKey={subText}
        sub={<span title={tone === 'bad' && failure ? failure : undefined} className={tone === 'bad' ? 'text-error' : tone === 'on' ? 'text-primary' : ''}>{subText}</span>}
        defaultOpen={l.current && !downloadedActive}
        hosts={hosts.map(h => {
          const st = stOf(h)
          return {
            host: h,
            st,
            title: st === 'failed' ? `${h} didn't play · try again` : st === 'ok' ? `${h} plays` : st === 'playing' ? `Playing from ${h}` : `${h}, not tried yet`,
            onPick: () => (!l.current && !hostStatus[idOf(h)] ? onSelectSource(l) : st === 'failed' ? onRetryHosts() : onSelectHost(idOf(h))),
          }
        })}
        link={l.page_url && (
          <a
            href={siteLink(l.source, l.page_url)}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={`Open on ${l.label} (opens in a new tab)`}
            className="inline-flex items-center gap-1.5 mx-2.5 mb-2.5 text-xs text-base-content/45 hover:text-base-content"
          >
            Open on {l.label}
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 5h6v6M19 5l-8 8M10 5H5v14h14v-5" /></svg>
          </a>
        )}
      />
    )
  }

  const toggle = cats.some(c => c.available)
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-2 pt-1 pb-2">
        <h2 className="text-sm font-semibold">Online</h2>
        {toggle && (
          <div role="group" aria-label="Language" className="flex flex-1 gap-1.5 ml-2">
            {cats.map(c => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === cat}
                disabled={!c.available}
                title={c.available ? `Stream in ${c.label}` : `No ${c.label} for this title`}
                onClick={() => pickCat(c.id)}
                className={`flex-1 py-1.5 rounded-[10px] text-[13px] font-semibold transition-colors duration-[180ms] disabled:opacity-35 disabled:cursor-default ${
                  c.id === cat ? 'bg-primary text-primary-content' : 'bg-white/6 hover:bg-white/11'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <NextUp lost={lost} next={next} onCancel={onCancelNext} />

      <div className="relative">
        <div ref={list}>{rows.map(l => siteRow(l))}</div>
        <div ref={ghostHost} aria-hidden="true" className="absolute inset-x-0 top-0 pointer-events-none" />
      </div>

      {!rows.length && !loading && !checking.length && (
        <p className="mx-2.5 mt-1 text-xs text-base-content/45">No site streams {catLabel} for this episode.</p>
      )}
      {missing.length > 0 && (
        <p className="mx-2.5 mt-2 mb-0.5 text-xs leading-normal text-base-content/45">
          No {catLabel} on {missing.map((m, i) => <span key={m}>{i > 0 && ', '}<s className="text-base-content/62">{m}</s></span>)}.
        </p>
      )}
      {(loading || checking.length > 0) && (
        <p className="mx-2.5 mt-2 flex items-center gap-2 text-xs text-base-content/45">
          <span className="loading loading-spinner w-3" />
          Still checking {checking.length ? checking.join(', ') : 'other sites'}…
        </p>
      )}
      {unreachable.length > 0 && (
        <p className="mx-2.5 mt-2 text-xs text-base-content/45">Couldn't reach {unreachable.join(', ')}.</p>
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
