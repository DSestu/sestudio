/**
 * Whether a title passes a genre selection.
 *
 * Narrowing, not widening: the title must carry *every* selected genre, matching
 * what the browse filter's `with_genres` does. An empty selection filters
 * nothing, and a title TMDB could not match has no genres to test — so it cannot
 * satisfy a non-empty selection rather than being let through by default.
 */
export function matchesAllGenres(
  genres: string[] | undefined,
  selected: Set<string>,
): boolean {
  if (!selected.size) return true
  if (!genres) return false
  return [...selected].every(pick => genres.includes(pick))
}

/** TMDB's genres, in French and paired for series ("Action & Adventure"), as one English list. */
const PLAIN: Record<string, string[]> = {
  'Action & Adventure': ['Action', 'Adventure'],
  Aventure: ['Adventure'],
  'Comédie': ['Comedy'],
  Documentaire: ['Documentary'],
  Drame: ['Drama'],
  Familial: ['Family'],
  Fantastique: ['Fantasy'],
  Guerre: ['War'],
  Histoire: ['History'],
  Horreur: ['Horror'],
  Musique: ['Music'],
  'Mystère': ['Mystery'],
  'Science-Fiction': ['Sci-Fi'],
  'Science-Fiction & Fantastique': ['Sci-Fi', 'Fantasy'],
  'Sci-Fi & Fantasy': ['Sci-Fi', 'Fantasy'],
  'Téléfilm': ['TV film'],
  'War & Politics': ['War', 'Politics'],
}

export const plainGenres = (genres: string[] = []): string[] => [...new Set(genres.flatMap(g => PLAIN[g] ?? [g]))]
