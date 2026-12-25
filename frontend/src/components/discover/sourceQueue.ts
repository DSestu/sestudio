import { checkSources, type SourceCheck } from '../../api'

/** Each check searches every site, so only a few run at a time. */
const AT_ONCE = 4

interface Job { title: string; year: number; film: boolean; done: (answer: SourceCheck | null) => void }

const waiting: Job[] = []
let running = 0
// So that scrolling back, or Back, shows the mark at once. Only full answers: a
// source that was silent may have the title.
const answers = new Map<string, SourceCheck>()

const keyOf = (t: Pick<Job, 'title' | 'year' | 'film'>) => `${t.film ? 'film' : 'series'}|${t.year}|${t.title}`

export function knownSources(title: Pick<Job, 'title' | 'year' | 'film'>): SourceCheck | undefined {
  return answers.get(keyOf(title))
}

function next() {
  while (running < AT_ONCE && waiting.length) {
    const job = waiting.shift()!
    running += 1
    void checkSources(job.title, job.year, job.film)
      .catch(() => null)
      .then(answer => {
        running -= 1
        if (answer && !answer.silent.length) answers.set(keyOf(job), answer)
        job.done(answer)
        next()
      })
  }
}

/** Ask which sources have a title, in turn. The function returned drops the
 *  question if it hasn't been asked yet, and says whether it did. */
export function askSources(job: Job): () => boolean {
  waiting.push(job)
  next()
  return () => {
    const i = waiting.indexOf(job)
    if (i >= 0) waiting.splice(i, 1)
    return i >= 0
  }
}
