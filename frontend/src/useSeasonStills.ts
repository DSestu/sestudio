import { useEffect, useState } from 'react'
import { fetchSeasonStills } from './api'

type Stills = Record<number, string>
/** Kept for the page's life, but not a failure. */
const known = new Map<string, Promise<Stills>>()

/** TMDB's picture of the episodes of *seasons*, by season then episode. Asks
 *  nothing without an *id*, which a private title never has. */
export function useSeasonStills(id: number | undefined, seasons: number[]): (season: number, episode: number) => string | undefined {
  const [found, setFound] = useState<Record<string, Stills>>({})
  const asked = id ? seasons.map(n => `${id}/${n}`).join(' ') : ''
  useEffect(() => {
    let live = true
    for (const key of asked.split(' ').filter(Boolean)) {
      const [tv, season] = key.split('/').map(Number)
      if (!known.has(key)) known.set(key, fetchSeasonStills(tv, season))
      known.get(key)!.then(
        stills => { if (live) setFound(all => (all[key] === stills ? all : { ...all, [key]: stills })) },
        () => known.delete(key),
      )
    }
    return () => { live = false }
  }, [asked])
  return (season, episode) => found[`${id}/${season}`]?.[episode]
}
