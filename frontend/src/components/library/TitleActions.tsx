import { useMemo, useState, type ReactNode } from 'react'
import { afterModal, useModalBack } from '../../useModalBack'
import { useMedia } from '../../useMedia'
import { Poster } from '../MediaCard'
import BottomSheet from '../watch/BottomSheet'
import Popover from '../watch/Popover'

export interface Action {
  label: string
  icon: ReactNode
  onSelect: () => void
}

export interface ActionsOf {
  name: string
  facts: ReactNode
  /** 16:9. */
  picture: string
  actions: Action[]
  /** What was pressed, which the menu opens by. */
  at: HTMLElement
}

/** What can be done with one title: a sheet on a phone, a menu by its card on a wider screen. */
export default function TitleActions({ target, onClose }: { target: ActionsOf | null; onClose: () => void }) {
  const phone = !useMedia('(min-width: 640px)')
  // Kept while it leaves.
  const [shown, setShown] = useState(target)
  if (target && target !== shown) setShown(target)
  useModalBack(!!target && phone, onClose)
  const at = shown?.at
  const anchor = useMemo(() => ({ current: at ?? null }), [at])
  if (!shown) return null
  const list = (
    <ul className="flex flex-col">
      {shown.actions.map(a => (
        <li key={a.label}>
          <button type="button" onClick={() => { onClose(); afterModal(a.onSelect) }} className="flex w-full items-center gap-4 rounded-field px-2 text-left hover:bg-base-content/8 max-sm:h-12.5 h-10 text-[15px] sm:text-sm">
            <span className="text-base-content/70" aria-hidden="true">{a.icon}</span>
            {a.label}
          </button>
        </li>
      ))}
    </ul>
  )
  if (!phone) return <Popover own open={!!target} onClose={onClose} anchor={anchor} label={shown.name} id="title-actions" className="w-60 p-1.5">{list}</Popover>
  return (
    <BottomSheet title={shown.name} open={!!target} onClose={onClose} heading={false}>
      <div className="mb-3 mt-3 flex items-center gap-3 px-1">
        {shown.picture && <Poster url={shown.picture} className="aspect-video w-27 shrink-0 rounded-box bg-base-300" />}
        <div className="min-w-0">
          <h2 className="line-clamp-2 font-semibold leading-snug">{shown.name}</h2>
          <p className="mt-1 flex items-center gap-2 text-[13px] text-base-content/70">{shown.facts}</p>
        </div>
      </div>
      {list}
    </BottomSheet>
  )
}
