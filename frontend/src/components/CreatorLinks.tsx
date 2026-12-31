import { useLive } from '../liveNow'
import { useNotifications } from '../notifications'
import { useWatchers } from '../watchers'
import SourceIcon from './SourceIcon'

interface Props {
  /** `rail`: the desktop sidebar's rows; `menu`: the phone's Discover menu tiles. */
  variant: 'rail' | 'menu'
  /** Navigates instead of the link, for a menu that must fold first. */
  onPick?: (href: string) => void
}

const HREF = '#/creators'

/**
 * YouTube and Twitch in Discover, always there: how many channels you follow,
 * who is live and how many new videos wait. One page holds both.
 */
export default function CreatorLinks({ variant, onPick }: Props) {
  const follows = useWatchers().filter(w => w.kind === 'channel').length
  const live = useLive(follows).length
  const { events } = useNotifications()
  const isOn = window.location.hash.startsWith(HREF)
  const rail = variant === 'rail'
  const fresh = events.filter(e => e.watcher_kind === 'channel' && !e.read_at).length
  const detail = follows
    ? [`${follows} followed`, live ? `${live} live` : null].filter(Boolean).join(' · ')
    : 'Paste a link to start'

  return (
    <>
      <p className={rail
        ? 'px-2 pt-2 pb-0.5 text-[10px] font-bold uppercase tracking-wide text-base-content/60'
        : 'mt-4 mb-2 text-xs font-semibold uppercase tracking-wide text-base-content/60'}
      >
        Creators
      </p>
      <a
        href={HREF}
        onClick={onPick && (e => { e.preventDefault(); onPick(HREF) })}
        aria-current={isOn ? 'page' : undefined}
        className={`flex items-center gap-2 rounded-box text-left transition-colors ${
          rail
            ? `px-2 py-1.5 ${isOn ? 'bg-base-300 text-base-content' : 'text-base-content/60 hover:bg-base-300/60 hover:text-base-content'}`
            : `border bg-base-300 px-2.5 py-2 ${isOn ? 'border-primary' : 'border-base-300'}`
        }`}
      >
        <SourceIcon id="youtube" label="YouTube" className={rail ? 'w-5 h-5 m-0.5' : 'w-5 h-5'} />
        <SourceIcon id="twitch" label="Twitch" className={rail ? 'w-5 h-5 m-0.5 -ml-1' : 'w-5 h-5'} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium leading-tight">YouTube & Twitch</span>
          <span className="block truncate text-[10.5px] leading-tight text-base-content/60">{detail}</span>
        </span>
        {fresh > 0 && (
          <span className="badge badge-xs border-0 bg-success/15 text-success font-semibold" aria-label={`${fresh} new`}>
            {fresh}
          </span>
        )}
      </a>
    </>
  )
}
