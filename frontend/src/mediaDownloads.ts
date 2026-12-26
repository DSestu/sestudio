import type { DownloadJob, TransferJob } from './api'

// Media's Downloads list, as words (docs/SPEC-media.md §7): what a download or a
// copy is called, and how far it is.

const FINISHED = ['done', 'failed', 'skipped', 'cancelled']
export const isLive = (job: { status: string }): boolean => !FINISHED.includes(job.status)

/** "H · S1 E7", or the file's own name when it says no episode. */
export function nameOfJob(job: Pick<DownloadJob, 'episode_name' | 'series'>): string {
  const file = job.episode_name.replace(/\.(mp4|mkv|webm|m4a|mp3)$/i, '')
  const ep = /S(\d+)\s*E(\d+)/i.exec(file)
  if (ep) return `${job.series || file.slice(0, ep.index).replace(/[\s._-]+$/, '') || 'Episode'} · S${Number(ep[1])} E${Number(ep[2])}`
  return job.series && !file.toLowerCase().includes(job.series.toLowerCase()) ? `${job.series} · ${file}` : file
}

const minutes = (min: number) => (min < 60 ? `${min} min left` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} left`)

/** yt-dlp's "05:12" or "1:02:03" as "6 min left"; its other words are left out. */
export function etaOf(eta: string): string {
  if (!/^\d+(:\d+){1,2}$/.test(eta)) return ''
  return minutes(Math.max(1, Math.ceil(eta.split(':').reduce((n, p) => n * 60 + Number(p), 0) / 60)))
}

export function transferLeft(job: Pick<TransferJob, 'bytes_per_second' | 'total_bytes' | 'done_bytes'>): string {
  if (!job.bytes_per_second) return ''
  return minutes(Math.max(1, Math.ceil((job.total_bytes - job.done_bytes) / job.bytes_per_second / 60)))
}

/** What runs first, in the order it was asked, then the last to finish. */
export function inOrder<T extends { status: string }>(jobs: T[], finished: (job: T) => number): T[] {
  return [...jobs.filter(isLive), ...jobs.filter(j => !isLive(j)).sort((a, b) => finished(b) - finished(a))]
}
