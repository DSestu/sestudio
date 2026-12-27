import { fmtTime } from '../music/format'

/** h:mm:ss, the hours only when there are any. */
export const time = (s: number) => s < 3600 ? fmtTime(s) : `${Math.floor(s / 3600)}:${fmtTime(s % 3600).padStart(5, '0')}`

/** The icon of a video brought back to this device. */
export const HERE = 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11'
