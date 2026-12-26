import { useEffect, useState } from 'react'
import { getPreference, heardIn } from './api'
import { PLAIN, choiceKey, lineAt, readChoice, said, tongues } from './listen'

/** The sentence said at *at* in an audio file, in the language it is listened to; '' until
 *  it is known, and where nothing is read. */
export function useSentence(file: { storage: string; folder: string; path: string; private: boolean } | null, at: number): string {
  const [found, setFound] = useState({ key: '', text: '' })
  const { storage = '', folder = '', path = '', private: hidden = false } = file ?? {}
  const key = file && at > 0 ? `${storage}|${path}|${at}` : ''
  useEffect(() => {
    if (!key) return
    let gone = false
    const choice = hidden ? Promise.resolve(PLAIN) : getPreference(choiceKey(storage, folder)).then(readChoice, () => PLAIN)
    Promise.all([heardIn(storage, path), choice]).then(([words, how]) => {
      if (!gone) setFound({ key, text: said(words.lines[lineAt(words.lines, at)], tongues(how, words.language).hear) })
    }, () => {})
    return () => { gone = true }
  }, [key, storage, folder, path, hidden, at])
  return found.key === key ? found.text : ''
}
