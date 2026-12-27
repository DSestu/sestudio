import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GLASS_BUTTON, pageHeaderMounted, useBell, useDeskSlots } from '../pageHeader'
import { AWAY, useBarsHidden } from '../barsHidden'
import LockButton from './private/LockButton'
import { useDiscoverTall } from '../discoverMenu'
import { useActiveServer } from '../servers'

// The phone's top card (docs/SPEC-nav-redesign.md §4.2): one floating glass
// card per page with its name, a status line, a ⋯ menu of the page's actions
// and, when the page has tabs, a second row with them. A page renders
// <PageHeader>; AppShell shows a default card (wordmark + Settings) on pages
// that don't (see pageHeader.ts).

const gearIcon = (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 6h9.75M10.5 6a1.5 1.5 0 11-3 0m3 0a1.5 1.5 0 10-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-9.75 0h9.75" />
  </svg>
)

/** Settings, at the end of the card's first row. A plain hash link: the router follows the hash. */
export function SettingsButton() {
  return (
    <a href="#/settings" aria-label="Settings" className={GLASS_BUTTON}>{gearIcon}</a>
  )
}

/** Activity as a bell with its unread count (or just a dot): Activity is out of the nav. */
export function ActivityBell({ dot = false }: { dot?: boolean }) {
  const { on, unread } = useBell()
  if (!on) return null
  return (
    <a
      href="#/notifications"
      aria-label={unread > 0 ? `Activity, ${unread} unread` : 'Activity'}
      className={`${GLASS_BUTTON} relative`}
    >
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0a3 3 0 11-6 0" />
      </svg>
      {unread > 0 && (dot
        ? <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" aria-hidden="true" />
        : <span className="absolute -top-1 -right-1 badge badge-primary badge-xs">{unread}</span>)}
    </a>
  )
}

/**
 * The floating glass card itself, phones only. Publishes its height as
 * --top-card-h so the page below starts clear of it.
 */
export function TopCard({ children, inPage = false, inert }: {
  children: ReactNode
  /** Leaves and comes back with the page's own scrolling, as on the player page,
   *  which pins its video there: neither over the video nor leaving a hole above it. */
  inPage?: boolean
  inert?: boolean
}) {
  const card = useRef<HTMLElement>(null)
  const hidden = useBarsHidden()
  const discoverTall = useDiscoverTall()
  const away = hidden || discoverTall
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const root = document.documentElement
    const publish = () => { if (el.offsetHeight) root.style.setProperty('--top-card-h', `${el.offsetHeight}px`) }
    publish()
    const watch = new ResizeObserver(publish)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return (
    <header
      ref={card}
      inert={inert}
      className={`md:hidden ${inPage ? 'absolute' : 'fixed'} inset-x-3 top-[calc(0.625rem+env(safe-area-inset-top))] z-40 glass rounded-2xl pl-5 pr-2.5 py-2.5 transition-[translate,opacity] ${AWAY(away, "-translate-y-[calc(100%+1.5rem)]")}`}
    >
      {children}
    </header>
  )
}

/** "via <server>" while another sestudio is in use (docs/SPEC-remote-servers.md
 *  §4 C): the one place that says where the data comes from. A link to the
 *  Servers page. Nothing while this machine serves itself. */
export function ViaChip({ className = '' }: { className?: string }) {
  const active = useActiveServer()
  if (!active) return null
  return (
    <a
      href="#/settings?s=servers"
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium max-w-full ${
        active.down || active.blocked ? 'bg-error/15 text-error' : 'bg-primary/18 text-primary'
      } ${className}`}
    >
      <svg className="size-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 8h14l-3-3M20 16H6l3 3" />
      </svg>
      <span className="truncate">{active.down ? `${active.name} not answering` : active.blocked ? `${active.name} blocked` : `via ${active.name}`}</span>
    </a>
  )
}

/** Name and status line, the left of the card's first row. */
export function CardTitle({ title, status, wrap = false, as: Heading = 'h2' }: { title: ReactNode; status?: ReactNode; wrap?: boolean; as?: 'h1' | 'h2' }) {
  return (
    <div className="min-w-0 flex-1 flex flex-col justify-center leading-tight">
      <Heading className={`text-xl font-semibold tracking-tight ${wrap ? "line-clamp-2 break-words" : "truncate"}`}>{title}</Heading>
      {status && <p className="mt-0.5 text-xs text-base-content/60 truncate">{status}</p>}
      <ViaChip className="mt-1 self-start" />
    </div>
  )
}

export interface HeaderTab<T extends string> {
  id: T
  label: string
  count?: number
}

interface Props<T extends string> {
  title: ReactNode
  /** One short line under the title; counts in it read best wrapped in <em>. */
  status?: ReactNode
  /** Shows a back button before the title instead of the page being a destination. */
  onBack?: () => void
  /** The page's actions, behind the ⋯ button. */
  menu?: ReactNode
  /**
   * A few toggles kept in sight instead of behind ⋯: in the desktop header,
   * and as a row of the phone card. Called once per layout, since a phone row
   * wants labelled cells where the desktop header has room for icons.
   */
  actions?: (layout: 'phone' | 'desk') => ReactNode
  /** The page's one primary action: a plus icon button on the phone card, a labelled button on desktop. */
  action?: { label: string; onClick: () => void; icon?: ReactNode
    /** A secondary action: untinted on the phone card, a ghost button on desktop. */
    quiet?: boolean }
  tabs?: HeaderTab<T>[]
  tab?: T
  onTab?: (id: T) => void
  /** Let the phone card scroll off with the page (a page that pins its own content). */
  inPage?: boolean
  /** Let a long title take two lines instead of ending in an ellipsis. */
  wrapTitle?: boolean
  /** A control that says where the page is looking (the Media storage switcher):
   *  beside the title on a desktop, a full-width row under it on a phone. */
  scope?: ReactNode
  /** The page's heading level: h2 by default, h1 on a page that is the app's main one. */
  as?: 'h1' | 'h2'
  /** The bell shows a dot instead of its count (the Music page, where the count competes with the music). */
  bellDot?: boolean
}

export default function PageHeader<T extends string>({ title, status, onBack, menu, actions, action, tabs, tab, onTab, inPage, wrapTitle, scope, as, bellDot }: Props<T>) {
  useEffect(() => { pageHeaderMounted(1); return () => pageHeaderMounted(-1) }, [])
  const desk = useDeskSlots()
  const back = onBack && (
    <button onClick={onBack} aria-label="Back" className={`${GLASS_BUTTON} -ml-2.5 mr-1`}>
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
      </svg>
    </button>
  )
  const plus = <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true"><path strokeLinecap="round" d="M12 5v14M5 12h14" /></svg>
  const segmented = tabs && onTab && <Segmented tabs={tabs} tab={tab} onTab={onTab} />
  return (
    <>
      <TopCard inPage={inPage}>
        <div className="flex items-center gap-2 min-h-11">
          {back}
          <CardTitle title={title} status={status} wrap={wrapTitle} as={as} />
          {action && <button onClick={action.onClick} aria-label={action.label} className={`${GLASS_BUTTON} ${action.quiet ? '' : 'bg-primary/24 text-primary'}`}>{action.icon ?? plus}</button>}
          {menu && <Menu>{menu}</Menu>}
          {!onBack && <ActivityBell dot={bellDot} />}
          {!onBack && <SettingsButton />}
          <LockButton />
        </div>
        {actions && <div className="mt-2.5 -ml-2.5 flex gap-1.5">{actions('phone')}</div>}
        {scope && <div className="mt-2 -ml-2.5">{scope}</div>}
        {segmented && <div className="mt-2.5 -ml-2.5">{segmented}</div>}
      </TopCard>
      {/* Desktop: the same pieces, around the search field in AppShell's card. */}
      {desk.title && createPortal(
        <div className={`flex items-center gap-2 min-w-0 ${scope ? 'max-w-[55%]' : 'max-w-[30%]'}`}>
          {back}
          <CardTitle title={title} status={status} wrap={wrapTitle} as={as} />
          {scope && <div className="min-w-0 ml-2">{scope}</div>}
        </div>,
        desk.title,
      )}
      {(menu || action || actions) && desk.menu && createPortal(
        <>
          {actions && <div className="flex items-center gap-1.5 shrink-0">{actions('desk')}</div>}
          {action && <button onClick={action.onClick} className={`btn btn-sm gap-1.5 shrink-0 ${action.quiet ? 'btn-ghost' : 'btn-primary'}`}>{action.icon ?? plus}{action.label}</button>}
          {menu && <Menu>{menu}</Menu>}
        </>,
        desk.menu,
      )}
      {segmented && desk.tabs && createPortal(<div className="pb-3 w-fit min-w-96">{segmented}</div>, desk.tabs)}
    </>
  )
}

/** The ⋯ button and the page's actions it unfolds. Any tap outside, or Escape, folds it. */
function Menu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(o => !o)} aria-label="More" aria-expanded={open} className={GLASS_BUTTON}>
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      <div
        inert={!open}
        className={`absolute right-0 top-12 z-10 w-64 rounded-2xl bg-base-200 border border-white/10 shadow-xl p-3 flex flex-col gap-3 origin-top-right transition-[scale,opacity] duration-200 ease-smooth motion-reduce:transition-opacity ${
          open ? 'scale-100 opacity-100' : 'scale-92 opacity-0 pointer-events-none'
        }`}
      >
        {children}
      </div>
    </div>
  )
}

/** The page's tabs as a segmented control, its pill sliding under the selected one. */
export function Segmented<T extends string>({ tabs, tab, onTab, pillRef }: {
  tabs: HeaderTab<T>[]
  tab?: T
  onTab: (id: T) => void
  /** For SwipeTabs, whose pill moves with the finger. */
  pillRef?: React.Ref<HTMLSpanElement>
}) {
  const index = Math.max(0, tabs.findIndex(t => t.id === tab))
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  /** Arrow keys move between tabs, as the tablist role promises. */
  const onKey = (e: React.KeyboardEvent) => {
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!delta) return
    e.preventDefault()
    const next = (index + delta + tabs.length) % tabs.length
    onTab(tabs[next].id)
    buttons.current[next]?.focus()
  }
  return (
    <div
      role="tablist"
      onKeyDown={onKey}
      className="relative grid rounded-xl bg-black/22 p-0.75"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      <span
        ref={pillRef}
        aria-hidden="true"
        className="absolute inset-y-0.75 left-0.75 rounded-[9px] bg-primary/24 transition-transform duration-[180ms] ease-smooth motion-reduce:transition-none"
        style={{ width: `calc((100% - 0.375rem) / ${tabs.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={el => { buttons.current[i] = el }}
          role="tab"
          aria-selected={t.id === tab}
          tabIndex={t.id === tab ? 0 : -1}
          onClick={() => onTab(t.id)}
          className={`relative hit h-8.5 px-3 rounded-[9px] flex items-center justify-center gap-1.5 text-[13px] transition-colors ${
            t.id === tab ? 'text-base-content font-semibold' : 'text-base-content/70 font-medium hover:text-base-content'
          }`}
        >
          <span className="truncate">{t.label}</span>
          {t.count !== undefined && <span className="text-[11px] opacity-70 tabular-nums">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}
