import { createContext, isValidElement, useContext, useId, useLayoutEffect, type ReactNode } from 'react'
import { normalizeTitle } from '../../normalizeTitle'

/**
 * The Settings search (docs/SPEC-settings.md §2, Search): every category's page
 * is mounted inside this context, and each row shows itself only when it
 * matches. So a result is the setting itself, and there is no second list of
 * settings to keep up to date.
 */
export interface SettingsSearch {
  words: string[]
  category: { id: string; name: string }
  /** A row that matches says so, for the counts and the order; returns how to take it back. */
  report: (row: string, category: string, score: number) => () => void
}

export const SettingsSearchContext = createContext<SettingsSearch | null>(null)

export const useSettingsSearch = () => useContext(SettingsSearchContext)

export const searchWords = (q: string) => normalizeTitle(q).split(/\s+/).filter(Boolean)

/** The text of a label or help, which may be wrapped in elements. */
export function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : ''
}

/** Where `words` start a word of `text`: "dub" is in "AI dubbing", not in "redub". */
export function wordRanges(text: string, words: string[]): [number, number][] {
  const plain = normalizeTitle(text)
  // Folding accents moved the letters: found, but not where it can be marked.
  const same = plain.length === text.length
  const any = [...words].sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  if (!any) return []
  return [...plain.matchAll(new RegExp(`(^|[^\\p{L}\\p{N}])(${any})`, 'gu'))].map(m => {
    const start = m.index + m[1].length
    return same ? [start, start + m[2].length] : [0, 0]
  })
}

/** 0 when a word is nowhere. The page's own name first, then the setting's, then other words for it, then its help. */
export function matchScore(words: string[], row: { category: string; label: string; keywords: string; help: string }): number {
  const fields = [row.help, row.keywords, row.label, row.category]
  return Math.min(...words.map(w => fields.findLastIndex(f => wordRanges(f, [w]).length > 0) + 1))
}

/** Whether a row shows: always, except in a search it does not match. */
export function useSettingMatch(label: ReactNode, help?: ReactNode, keywords = ''): boolean {
  const search = useSettingsSearch()
  const id = useId()
  const score = search
    ? matchScore(search.words, { category: search.category.name, label: textOf(label), help: textOf(help), keywords })
    : 1
  const report = search?.report
  const category = search?.category.id
  useLayoutEffect(() => {
    if (report && category && score) return report(id, category, score)
  }, [report, category, id, score])
  return score > 0
}
