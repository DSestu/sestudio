// Pure helpers for private storages in lists and downloads (docs/SPEC-private-mode.md §3.7a, M2).

/** Public storages first, private ones after (they only come back from the server while unlocked). */
export function splitPrivate<T extends { private?: boolean }>(list: T[]): { pub: T[]; priv: T[] } {
  return { pub: list.filter(s => !s.private), priv: list.filter(s => s.private) }
}

/** Items saved into a private storage; untouched unless private mode is open and one was picked. */
export function withStorage<T extends { storage?: string }>(items: T[], storage: string | undefined, open: boolean): T[] {
  return open && storage ? items.map(i => ({ ...i, storage })) : items
}
