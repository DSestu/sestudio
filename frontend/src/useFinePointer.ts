import { useMedia } from './useMedia'

/** True where hovering works (a mouse or a trackpad); false on touch screens. */
export const useFinePointer = () => useMedia('(hover: hover) and (pointer: fine)')
