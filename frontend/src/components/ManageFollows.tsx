import { useEffect, useRef } from 'react'
import { useModalBack } from '../useModalBack'
import FollowedChannels from './FollowedChannels'
import FollowSearch from './FollowSearch'
import ImportFollows from './ImportFollows'

/**
 * Following, auto-download, unfollow and import in one place
 * (docs/SPEC-youtube-browsing.md §3.2): a side panel on desktop, a bottom
 * sheet on phones, over a scrim that closes it.
 */
export default function ManageFollows({ count, source, onClose }: { count: number; source: string; onClose: () => void }) {
  useModalBack(true, onClose)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    panel.current?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <div className="absolute inset-0 bg-black/55" aria-hidden="true" />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manage-title"
        onClick={e => e.stopPropagation()}
        className="absolute flex flex-col gap-4 bg-base-200 border-base-300 outline-none overflow-y-auto overscroll-contain
          max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[85dvh] max-sm:rounded-t-2xl max-sm:border-t max-sm:px-4 max-sm:pt-3 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]
          sm:right-0 sm:top-0 sm:h-dvh sm:w-[460px] sm:border-l sm:p-6"
      >
        <div className="sm:hidden mx-auto h-1 w-10 shrink-0 rounded-full bg-base-content/20" aria-hidden="true" />
        <div className="flex items-center gap-2">
          <h2 id="manage-title" className="text-xl font-semibold tracking-tight">
            Following <span className="font-normal text-base-content/50 tabular-nums">{count}</span>
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="btn btn-ghost btn-sm btn-square ml-auto">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <FollowSearch source={source} />
        <FollowedChannels source={source || undefined} inPanel />
        <details className="group rounded-box border border-base-300 px-4 py-3 shrink-0">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <svg className="w-4 h-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 6l6 6-6 6" />
            </svg>
            Import many at once
          </summary>
          <p className="mt-2 text-xs text-base-content/50">Your YouTube subscriptions, or a list of Twitch names.</p>
          <div className="mt-3">
            <ImportFollows />
          </div>
        </details>
      </div>
    </div>
  )
}
