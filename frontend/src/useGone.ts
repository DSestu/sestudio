import { useState } from 'react'

/** How far a wait of *left* seconds has gone, 0..1, against the longest told
 *  since *key* changed; null while there is no telling. */
export function useGone(key: string, left: number | null): number {
  const [wait, setWait] = useState({ key: '', from: 0 })
  if (left !== null && (wait.key !== key || left > wait.from)) setWait({ key, from: left })
  return left !== null && wait.key === key && wait.from > 0 ? 1 - left / wait.from : 0
}
