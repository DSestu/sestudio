import type { TmdbMeta } from '../../api'

/** TMDB's wide picture of a title, at the size it is drawn. */
export const wide = (meta: TmdbMeta | undefined, size: 'w300' | 'w780' | 'w1280'): string =>
  meta?.backdrop_url.replace('/w1280/', `/${size}/`) ?? ''

/** Its poster: TMDB's, sharper and the same everywhere, else the one it was saved with. */
export const posterOf = (meta: TmdbMeta | undefined, saved: string, size: 'w342' | 'w780' = 'w342'): string =>
  meta?.poster_url.replace('/w342/', `/${size}/`) || saved
