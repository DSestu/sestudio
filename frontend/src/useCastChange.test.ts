import { expect, it, vi } from 'vitest'
import { changer, type Job } from './useCastChange'

const job = (asked: string, tab: Job['tab'] = 'picture'): Job => ({ tab, want: {}, asked, still: 'at 1080p' })

/** A TV that answers when told to. */
function tv() {
  const said: string[] = [], waiting: { job: Job; yes: (later: boolean) => void; no: (e: Error) => void }[] = []
  const change = changer(
    j => new Promise((yes, no) => waiting.push({ job: j, yes, no })),
    { took: j => said.push(`took ${j.asked}`), refused: j => said.push(`refused ${j.asked}`), over: j => said.push(`over ${j.asked}`) },
  )
  const answer = async (ok: boolean) => {
    const w = waiting.shift()!
    if (ok) w.yes(true)
    else w.no(new Error('500'))
    await new Promise(r => setTimeout(r))
  }
  return { said, change, answer, asked: () => waiting.map(w => w.job.asked) }
}

it('a change is taken, or refused and said', async () => {
  const t = tv()
  void t.change(job('720p'))
  await t.answer(true)
  void t.change(job('480p'))
  await t.answer(false)
  expect(t.said).toEqual(['took 720p', 'over 720p', 'refused 480p', 'over 480p'])
})

it('one asked meanwhile replaces the one waiting, and the other tab waits its turn', async () => {
  const t = tv()
  for (const j of [job('720p'), job('480p'), job('French', 'sound'), job('360p')]) void t.change(j)
  expect(t.asked()).toEqual(['720p']) // one at a time
  await t.answer(false) // not said: another was asked since
  expect(t.asked()).toEqual(['360p'])
  await t.answer(true)
  await t.answer(true)
  expect(t.said).toEqual(['over 720p', 'took 360p', 'over 360p', 'took French', 'over French'])
  await vi.waitFor(() => expect(t.asked()).toEqual([]))
})
