/** The house curve and its exit twin (DESIGN.md, motion). */
export const EASE = 'cubic-bezier(.2,.8,.2,1)'
export const EASE_IN = 'cubic-bezier(.4,0,.9,.4)'

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// What moves things; under reduced motion only fades and colour are kept.
const MOVING = ['transform', 'translate', 'scale', 'rotate', 'clipPath', 'filter', 'gridTemplateRows', 'height', 'left', 'width']

/**
 * Element.animate with the house defaults. Under reduced motion the moving
 * properties are dropped (`essential` keeps them, for a bar that carries timing),
 * and null comes back when nothing is left to animate.
 */
export function animate(
  el: Element | null | undefined,
  frames: Keyframe[],
  ms: number,
  o: { ease?: string; delay?: number; fill?: FillMode; essential?: boolean } = {},
): Animation | null {
  if (!el) return null
  let kf = frames
  if (reducedMotion() && !o.essential) {
    kf = frames.map(f => Object.fromEntries(Object.entries(f).filter(([k]) => !MOVING.includes(k))))
    if (kf.every(f => Object.keys(f).every(k => k === 'offset' || k === 'easing'))) return null
  }
  return el.animate(kf, { duration: ms, easing: o.ease ?? EASE, delay: o.delay ?? 0, fill: o.fill ?? 'backwards' })
}
