import { useState } from 'react'
import { pollWatcher, type ActivityCounts, type ActivityShow, type Watcher } from '../../api'
import type { Navigate } from '../../nav'
import { timeAgo } from '../../notifications'
import { useSettings } from '../../useSettings'
import { causeOf, fullNameOf, INTERVALS, intervalLabel, intervalSetting, kindLabel, nameOf, platformOf } from '../../watcherKinds'
import { refreshWatchers, updateWatcher } from '../../watchers'
import CriteriaWatcherForm from '../CriteriaWatcherForm'
import WatchersIntro from '../WatchersIntro'
import WatcherPicture from './WatcherPicture'

interface Props {
  watchers: Watcher[]
  show: ActivityShow
  onShow: (show: ActivityShow) => void
  counts: ActivityCounts
  /** Leaves the list at once; the page holds the removal back for its Undo. */
  onRemove: (watcher: Watcher) => void
  /** A check has run: there may be news. */
  onChecked: () => void
  tmdbConfigured: boolean
  navigate: Navigate
}

/** Keeps failing, or was switched off for it: what this list interrupts for. */
const failing = (w: Watcher) => w.consecutive_failures > 0 || (!w.enabled && !!w.last_error)

/** "Couldn't turn this off: the server didn't answer." */
const problem = (what: string, e: unknown) =>
  `Couldn’t ${what}: ${e instanceof TypeError || (e instanceof Error && /\b5\d\d$/.test(e.message)) ? 'the server didn’t answer' : 'the server refused'}.`

interface Failure { text: string; retry: () => void }

/** Runs one watcher's changes, keeping its busy state and its last failure. */
function useChanges(watcher: Watcher, onChecked: () => void) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)

  async function change(what: string, run: () => Promise<unknown>) {
    setBusy(true)
    setFailure(null)
    try {
      await run()
    } catch (e) {
      setFailure({ text: problem(what, e), retry: () => void change(what, run) })
    } finally {
      setBusy(false)
    }
  }

  const patch = (what: string, fields: Parameters<typeof updateWatcher>[1]) =>
    void change(what, () => updateWatcher(watcher.id, fields))

  const check = () => void change('check this', async () => {
    if (!watcher.enabled && failing(watcher)) await updateWatcher(watcher.id, { enabled: true })
    const result = await pollWatcher(watcher.id)
    void refreshWatchers()
    onChecked()
    if (result.error) {
      setFailure({ text: `The check failed: ${causeOf(result.error)}.`, retry: check })
    }
  })

  return { busy, failure, patch, check }
}

function Failed({ failure }: { failure: Failure | null }) {
  return (
    <div role="alert">
      {failure && (
        <p className="text-[13px] text-error leading-snug">
          {failure.text}{' '}
          <button className="relative hit font-semibold text-base-content underline underline-offset-3" onClick={failure.retry}>Retry</button>
        </p>
      )}
    </div>
  )
}

const action = 'btn btn-ghost btn-sm h-11 lg:h-9 px-2.5 font-medium'

function Broken({ watcher, on, onShow, onRemove, onChecked }: { watcher: Watcher; on: boolean } & Pick<Props, 'onShow' | 'onRemove' | 'onChecked'>) {
  const [details, setDetails] = useState(false)
  const { busy, failure, check } = useChanges(watcher, onChecked)
  const n = watcher.consecutive_failures
  const checks = n === 1 ? 'check' : `${n} checks`
  const cause = causeOf(watcher.last_error ?? '')
  return (
    <li className="mx-0.5 mb-1.5 rounded-box border border-warning/40 bg-warning/7 px-3 pt-3 pb-1.5">
      <button
        className={`w-full flex items-center gap-2.5 text-left rounded-box transition-colors ${on ? 'text-primary' : 'hover:text-primary'}`}
        aria-pressed={on}
        aria-label={`Only ${fullNameOf(watcher)}`}
        onClick={() => onShow(on ? 'all' : `${watcher.id}`)}
      >
        <WatcherPicture watcher={watcher} />
        <span className="min-w-0 font-semibold leading-snug break-words">{nameOf(watcher)}</span>
      </button>
      <p className="mt-2 text-[13px] text-warning leading-snug">
        {watcher.enabled
          ? `The last ${checks} failed: ${cause}. It will be tried again.`
          : `Switched off after ${n ? `${n} ` : ''}failed checks: ${cause}.`}
      </p>
      {details && <p className="mt-1.5 text-xs text-base-content/70 break-words">{watcher.last_error}</p>}
      <Failed failure={failure} />
      <div className="flex flex-wrap -mx-2 mt-0.5">
        <button className={action} disabled={busy} onClick={check}>
          {busy && <span className="loading loading-spinner loading-xs" />}
          Try again
        </button>
        {watcher.last_error && (
          <button className={`${action} text-base-content/70`} aria-expanded={details} onClick={() => setDetails(d => !d)}>Details</button>
        )}
        <button className={`${action} text-error`} disabled={busy} onClick={() => onRemove(watcher)}>Remove</button>
      </div>
    </li>
  )
}

function Line({ watcher, on, unread, onShow, onRemove, onChecked }: { watcher: Watcher; on: boolean; unread: number } & Pick<Props, 'onShow' | 'onRemove' | 'onChecked'>) {
  const [open, setOpen] = useState(false)
  const [settings] = useSettings()
  const { busy, failure, patch, check } = useChanges(watcher, onChecked)
  const checked = !watcher.enabled ? 'paused'
    : watcher.baselined_at === null ? 'not checked yet'
    : watcher.last_ok_at ? `checked ${timeAgo(watcher.last_ok_at)}` : ''
  const byDefault = settings[intervalSetting(watcher.kind, watcher.config)]
  const own = watcher.interval_seconds
  const setting = 'flex items-center justify-between gap-3 min-h-11 lg:min-h-9 text-sm cursor-pointer'
  return (
    <li className={`rounded-box transition-colors ${on ? 'bg-primary/13' : open ? 'bg-base-200' : 'hover:bg-base-200/70'}`}>
      <div className="flex items-center">
        <button
          className="flex-1 min-w-0 flex items-center gap-2.5 py-2 pl-2 text-left rounded-box"
          aria-pressed={on}
          aria-label={`Only ${fullNameOf(watcher)}${unread ? `, ${unread} new` : ''}`}
          onClick={() => onShow(on ? 'all' : `${watcher.id}`)}
        >
          <WatcherPicture watcher={watcher} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-sm font-medium ${on ? 'text-primary' : ''}`}>{nameOf(watcher)}</span>
            <span className="block truncate text-xs text-base-content/70">
              {[platformOf(watcher) || kindLabel(watcher.kind), checked].filter(Boolean).join(' · ')}
            </span>
          </span>
          {unread > 0 && <span className="text-xs font-semibold text-primary tabular-nums">{unread}</span>}
        </button>
        <button
          className="w-11 h-12 shrink-0 grid place-items-center rounded-box text-base-content/65 hover:text-base-content"
          aria-expanded={open}
          aria-label={`Settings for ${fullNameOf(watcher)}`}
          onClick={() => setOpen(o => !o)}
        >
          <svg className={`size-4 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="pl-13 pr-3 pb-2">
          <label className={setting}>
            Active
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={watcher.enabled}
              disabled={busy}
              onChange={e => patch(e.target.checked ? 'turn this on' : 'turn this off', { enabled: e.target.checked })}
            />
          </label>
          <label className={setting}>
            Download automatically
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={watcher.auto_download}
              disabled={busy}
              onChange={e => patch(e.target.checked ? 'turn this on' : 'turn this off', { auto_download: e.target.checked })}
            />
          </label>
          <label className={setting}>
            Check
            <select
              className="select select-sm w-auto min-w-0 pl-2.5 pr-7 text-[13px]"
              value={own}
              disabled={busy}
              onChange={e => patch('change how often this is checked', { interval_seconds: Number(e.target.value) })}
            >
              <option value={0}>{byDefault ? `Default (${intervalLabel(byDefault).toLowerCase().replace('every ', '')})` : 'Default'}</option>
              {own !== 0 && !INTERVALS.some(i => i.value === own) && <option value={own}>{intervalLabel(own)}</option>}
              {INTERVALS.map(i => <option key={i.value} value={i.value}>{i.label}</option>)}
            </select>
          </label>
          <Failed failure={failure} />
          <div className="flex -mx-2.5 mt-0.5">
            <button className={action} disabled={busy} onClick={check}>
              {busy && <span className="loading loading-spinner loading-xs" />}
              Check now
            </button>
            <button className={`${action} text-error`} disabled={busy} onClick={() => onRemove(watcher)}>Remove</button>
          </div>
        </div>
      )}
    </li>
  )
}

/**
 * What is being watched, and whether any of it needs a hand. Beside the feed on
 * a wide screen, in a column that scrolls by itself; folded into one line above
 * it on a phone, where the feed comes first.
 *
 * Creating a watcher happens where the thing to watch is, the bell on a title;
 * only the ones made from filters start here.
 */
export default function WatchersPanel({ watchers, show, onShow, counts, onRemove, onChecked, tmdbConfigured, navigate }: Props) {
  const [open, setOpen] = useState(false)
  const attention = watchers.filter(failing).length
  // On a phone the list covers the feed it narrows: picking one folds it.
  const pick = (next: ActivityShow) => {
    setOpen(false)
    onShow(next)
  }
  const heading = (
    <>
      Watchers
      <span className="font-normal text-base-content/65 tabular-nums">{watchers.length || 'none yet'}</span>
      {attention > 0 && (
        <span className="ml-auto flex items-center gap-1.5 text-[13px] font-medium text-warning">
          <span className="size-2 rounded-full bg-warning" aria-hidden="true" />
          {attention} need{attention === 1 ? 's' : ''} attention
        </span>
      )}
    </>
  )
  const head = 'w-full flex items-center gap-2 px-3.5 min-h-11 shrink-0 text-sm font-semibold'
  return (
    <aside aria-label="Watchers" className="flex flex-col min-h-0 rounded-box bg-base-200/60 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem-var(--music-bar,0rem))]">
      <button className={`${head} lg:hidden`} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <svg className={`size-3.5 text-base-content/60 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 5l7 7-7 7" />
        </svg>
        {heading}
      </button>
      <h3 className={`${head} max-lg:hidden`}>{heading}</h3>
      <div className={`${open ? 'flex' : 'hidden'} lg:flex flex-col min-h-0`}>
        <div className="min-h-0 lg:overflow-y-auto overscroll-contain px-1.5 [scrollbar-width:thin]">
          <ul>
            {watchers.filter(failing).map(w => <Broken key={w.id} watcher={w} on={show === `${w.id}`} onShow={pick} {...{ onRemove, onChecked }} />)}
            {watchers.filter(w => !failing(w)).map(w => (
              <Line key={w.id} watcher={w} on={show === `${w.id}`} unread={counts.watchers[w.id] ?? 0} onShow={pick} {...{ onRemove, onChecked }} />
            ))}
          </ul>
          <div className="px-2 py-1"><WatchersIntro navigate={navigate} hasWatchers={watchers.length > 0} /></div>
        </div>
        <div className="shrink-0 max-h-[70dvh] lg:overflow-y-auto p-1.5"><CriteriaWatcherForm tmdbConfigured={tmdbConfigured} /></div>
      </div>
    </aside>
  )
}
