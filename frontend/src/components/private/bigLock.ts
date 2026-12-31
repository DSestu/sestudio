import { animate, EASE, reducedMotion } from '../../motion'

// The big lock of private mode (docs/SPEC-private-mode.md §3.7): it swings open over the
// page on an unlock, and shuts over everything on a lock. Plain DOM, not React: it covers
// the page while the page is reloaded, and is the first thing the new one draws.

const LOCKED = 'sestudio.locked'

/** From the tap to the shut lock. */
const SHUT_MS = 320

const OPEN = { transform: 'rotate(-14deg) translateY(-1.6px)', strokeDashoffset: '22' }
const SHUT = { transform: 'none', strokeDashoffset: '0' }

let shown: HTMLElement | null = null

/** Draw it. `cover` hides the page behind it and takes the taps; without, both go through. */
function draw(open: boolean, cover: boolean, say: string): HTMLElement {
  shown?.remove()
  const el = document.createElement('div')
  // A manual popover: above open dialogs too.
  el.popover = 'manual'
  el.className = `fixed inset-0 m-0 p-0 border-0 w-full h-full max-w-none max-h-none overflow-hidden flex flex-col items-center justify-center gap-5 text-base-content ${cover ? 'bg-base-100' : 'bg-transparent pointer-events-none'}`
  el.innerHTML = `
    <div data-box class="glass glass-solid relative size-32 rounded-[36px] grid place-items-center overflow-hidden">
      <i data-tint class="absolute inset-0 bg-primary opacity-0"></i>
      <svg class="relative size-15" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path pathLength="100" stroke-dasharray="100" style="transform-box:view-box;transform-origin:8px 11px" d="M8 11V8a4 4 0 0 1 8 0v3"/>
        <rect x="5" y="11" width="14" height="10" rx="2"/>
      </svg>
    </div>
    <p role="status" class="sr-only"></p>`
  Object.assign(el.querySelector('path')!.style, open ? OPEN : SHUT)
  document.body.append(el)
  el.showPopover?.()
  el.querySelector('p')!.textContent = say
  shown = el
  return el
}

const box = (el: HTMLElement) => el.querySelector('[data-box]')

function arrive(el: HTMLElement) {
  animate(box(el), [{ opacity: 0.4, transform: 'scale(.86)' }, { opacity: 1, transform: 'none' }], 140)
}

function swing(el: HTMLElement, from: typeof OPEN, to: typeof OPEN, ms: number, delay: number, ease: string) {
  const path = el.querySelector('path')!
  Object.assign(path.style, to)
  if (!reducedMotion()) animate(path, [from, to], ms, { delay, ease })
}

function leave(el: HTMLElement, delay: number) {
  const gone = () => { el.remove(); if (shown === el) shown = null }
  animate(el, [{ opacity: 1 }, { opacity: 0 }], 180, { delay, fill: 'both' })
  setTimeout(gone, delay + 180) // not on the animation's end: a hidden tab runs none
}

/** Private mode opened: the lock swings open over the page, and goes. */
export function showUnlocked(): void {
  if (typeof document === 'undefined') return
  const el = draw(false, false, 'Unlocked')
  arrive(el)
  swing(el, SHUT, OPEN, 220, 160, EASE)
  leave(el, 620)
}

/** Hide the whole page at once and shut the lock over it. Resolves once it is shut. */
export function showLocking(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve()
  const el = draw(true, true, 'Locked')
  document.querySelectorAll<HTMLMediaElement>('video, audio').forEach(m => m.pause())
  arrive(el)
  swing(el, OPEN, SHUT, 200, 120, 'cubic-bezier(.5,0,.8,.5)')
  animate(el.querySelector('svg'), [{ transform: 'none' }, { transform: 'translateY(1.5px)', offset: 0.3 }, { transform: 'none' }], 160, { delay: SHUT_MS - 10 })
  animate(el.querySelector('[data-tint]'), [{ opacity: 0 }, { opacity: 0.55, offset: 0.2 }, { opacity: 0 }], 380, { delay: SHUT_MS - 20 })
  return new Promise(done => { setTimeout(done, SHUT_MS) })
}

/** The server did not take the lock yet: say why the page stays covered. */
export function sayWaiting(): void {
  const p = shown?.querySelector('p')
  if (!p) return
  p.className = 'text-sm text-base-content/60'
  p.textContent = 'Locked. Waiting for the server…'
}

/** Reload the page, and have the new one start under the shut lock. */
export function reloadLocked(): void {
  if (typeof location === 'undefined') return
  try { sessionStorage.setItem(LOCKED, '1') } catch { /* it only comes back without the lock */ }
  location.reload()
}

/** At start: after a lock, the shut lock is still there, and lets the page through. */
export function finishLocking(): void {
  try {
    if (!sessionStorage.getItem(LOCKED)) return
    sessionStorage.removeItem(LOCKED)
  } catch { return }
  // Wipes the browser's cache. Asked here, where nothing waits for it: it can take half a
  // minute, and a beacon from the page before is lost when a service worker controls it.
  void fetch('/api/private/lock?wipe=true', { method: 'POST' }).catch(() => {})
  if (typeof document === 'undefined') return
  leave(draw(false, false, 'Locked'), 260)
}
