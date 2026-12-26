import { useState } from 'react'
import type { DownloadJob } from './api'
import { isOver, runOf, type Run } from './downloadPicks'

/** The downloads of *series* under way, kept as one run until the next starts,
 *  so "2 of 8" stays of 8 as they finish. */
export function useTitleRun(jobs: DownloadJob[], series: string): Run | null {
  const [ids, setIds] = useState<string[]>([])
  const [of, setOf] = useState(series)
  const active = jobs.filter(j => j.series === series && !isOver(j)).map(j => j.id)
  // Adjusted during render: a run in two halves would flash its first count.
  if (of !== series) {
    setOf(series)
    setIds(active)
  } else if (active.some(id => !ids.includes(id))) {
    setIds(active.some(id => ids.includes(id)) ? [...new Set([...ids, ...active])] : active)
  }
  return runOf(jobs, ids)
}
