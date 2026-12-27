import { Segmented } from './PageHeader'
import { useSwipeTabs, type Pages } from './useSwipeTabs'

/** Segmented tabs over pages that slide (useSwipeTabs). */
export default function SwipeTabs<T extends string>({ tabs, ...rest }: Pages<T> & { tabs: { id: T; label: string }[] }) {
  const { pager, pick, pill } = useSwipeTabs({ tabs, ...rest })
  return (
    <>
      {tabs.length > 1 && <Segmented tabs={tabs} tab={rest.tab} onTab={pick} pillRef={pill} />}
      {pager}
    </>
  )
}
