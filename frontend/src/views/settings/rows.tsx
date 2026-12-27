import { Fragment, useId, useState, type ReactNode, type SelectHTMLAttributes } from 'react'
import { useSettingMatch, useSettingsSearch, wordRanges } from './settingsSearch'

/**
 * The pieces every Settings category is built from (docs/SPEC-settings.md §2):
 * a group is a flat rounded panel of rows, an optional title above it and an
 * optional footnote below; a row puts its label (and one line of help) on the
 * left and its control on the right. In a Settings search, a row that does not
 * match is not there, and a group left without rows hides.
 */
export function SettingsGroup({ title, footnote, children }: {
  title?: string
  footnote?: ReactNode
  children: ReactNode
}) {
  const id = useId()
  const search = useSettingsSearch()
  return (
    <section aria-labelledby={title || search ? id : undefined} className={`flex flex-col ${search ? 'not-has-data-setting:hidden' : ''}`}>
      {search ? (
        // Out of its page, a group says which one it is on, and opens it.
        <h3 id={id} className="px-1.5 pb-1.5 text-xs font-semibold">
          <a href={`#/settings?s=${search.category.id}`} className="inline-flex items-center gap-1 rounded text-base-content/70 hover:text-primary transition-colors">
            {search.category.name}{title && ` › ${title}`}
            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </a>
        </h3>
      ) : title && <h3 id={id} className="text-xs font-semibold text-base-content/50 px-1.5 pb-1.5">{title}</h3>}
      <div className="rounded-[14px] bg-base-200">{children}</div>
      {footnote && <div className="text-xs leading-relaxed text-base-content/50 px-2 pt-1.5">{footnote}</div>}
    </section>
  )
}

/** Rows share an inset hairline between them, as in a native list. */
const ROW = 'mx-3 min-h-14 py-2.5 border-base-300 not-first:border-t'

/** The searched words, marked in a label or a line of help. */
function Marked({ children }: { children: ReactNode }) {
  const search = useSettingsSearch()
  if (!search || typeof children !== 'string') return children
  const ranges = wordRanges(children, search.words).filter(([start, end]) => end > start)
  return (
    <>
      {ranges.map(([start, end], i) => (
        <Fragment key={start}>
          {children.slice(i ? ranges[i - 1][1] : 0, start)}
          <mark className="rounded-[3px] bg-primary/28 text-inherit">{children.slice(start, end)}</mark>
        </Fragment>
      ))}
      {children.slice(ranges.at(-1)?.[1] ?? 0)}
    </>
  )
}

export function SettingRow({ label, help, keywords, htmlFor, children, stacked = false }: {
  label: ReactNode
  help?: ReactNode
  /** Other words people search this setting by. */
  keywords?: string
  /** The id of the control, so a click on the label reaches it. */
  htmlFor?: string
  children?: ReactNode
  /** The control under the label instead of beside it (sliders, chips). */
  stacked?: boolean
}) {
  if (!useSettingMatch(label, help, keywords)) return null
  const text = (
    <div className="flex-1 min-w-0">
      {htmlFor ? <label htmlFor={htmlFor} className="block text-[15px] font-medium leading-snug"><Marked>{label}</Marked></label>
        : <div className="text-[15px] font-medium leading-snug"><Marked>{label}</Marked></div>}
      {help && <div className="text-xs text-base-content/50 mt-0.5 leading-snug"><Marked>{help}</Marked></div>}
    </div>
  )
  return stacked ? (
    <div data-setting className={`${ROW} flex flex-col gap-2.5 justify-center`}>{text}{children}</div>
  ) : (
    <div data-setting className={`${ROW} flex items-center gap-3`}>{text}{children}</div>
  )
}

/** A switch row: the whole row is the label, so it is one large tap target. */
export function ToggleRow({ label, help, keywords, checked, onChange, danger = false, disabled = false, busy = false }: {
  label: ReactNode
  help?: ReactNode
  keywords?: string
  checked: boolean
  onChange: (on: boolean) => void
  /** Red, for a switch whose effect cannot be undone. */
  danger?: boolean
  disabled?: boolean
  busy?: boolean
}) {
  if (!useSettingMatch(label, help, keywords)) return null
  return (
    <label data-setting className={`${ROW} flex items-center gap-3 cursor-pointer`}>
      <div className="flex-1 min-w-0">
        <div className="text-[15px] font-medium leading-snug"><Marked>{label}</Marked></div>
        {help && <div className={`text-xs mt-0.5 leading-snug ${danger ? 'text-error/85' : 'text-base-content/50'}`}><Marked>{help}</Marked></div>}
      </div>
      {busy && <span className="loading loading-spinner loading-xs" />}
      <input
        type="checkbox"
        className={`toggle ${danger ? 'toggle-error' : 'toggle-primary'}`}
        checked={checked}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
      />
    </label>
  )
}

/** A choice of two or three short values, all in sight: a radio group drawn as a segmented control. */
export function Choice<T extends string | number>({ label, value, options, onChange }: {
  /** Names the group for screen readers; the row shows the visible label. */
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 rounded-[10px] bg-base-100 p-0.75 gap-0.5">
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
            o.value === value ? 'bg-primary/22 text-primary' : 'text-base-content/60 hover:text-base-content'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A native select inside a row: the current value and a chevron on the page's base. */
export function RowSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className="select select-sm w-auto max-w-[55%] shrink-0 bg-base-100 border-0 text-sm" />
}

/** A row that opens another page: the whole row is the link, with a chevron. */
export function LinkRow({ href, label, help, keywords }: { href: string; label: ReactNode; help?: ReactNode; keywords?: string }) {
  if (!useSettingMatch(label, help, keywords)) return null
  return (
    <a data-setting href={href} className={`${ROW} flex items-center gap-3 group`}>
      <div className="flex-1 min-w-0">
        <div className="text-[15px] font-medium leading-snug group-hover:text-primary transition-colors"><Marked>{label}</Marked></div>
        {help && <div className="text-xs text-base-content/50 mt-0.5 leading-snug"><Marked>{help}</Marked></div>}
      </div>
      <svg className="size-4 text-base-content/35" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 6l6 6-6 6" />
      </svg>
    </a>
  )
}

/** A link that leaves the app, marked by an icon and for screen readers, not colour alone. */
export function ExternalLink({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={`link link-hover inline-flex items-center gap-1 ${className}`}>
      {children}
      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M13 5h6v6M19 5l-8 8M10 5H5v14h14v-5" />
      </svg>
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="btn btn-sm btn-ghost"
      onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => {})}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}
