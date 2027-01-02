import type { StreamSource } from '../../api'

/** Whether the video loaded in the player is the episode's (*key*, played from
 *  *source*): the one before plays on until the next one's source is found, and
 *  its position is not the next one's. */
export function isOnScreen(
  shown: { key: string; source: StreamSource } | null, key: string, source: StreamSource | null,
): boolean {
  return !!shown && (shown.key === key || shown.source === source)
}
