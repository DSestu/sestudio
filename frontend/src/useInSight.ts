import { useEffect, useRef, useState } from 'react'

/** Whether an element has ever been in sight, and has stayed there while the list is still.
 *  `idle`: it cannot be seen, wherever it is. */
export function useInSight(idle: boolean) {
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (idle) return
    let timer = 0
    const watch = new IntersectionObserver(([e]) => {
      clearTimeout(timer)
      if (!e.isIntersecting) { setSettled(false); return }
      setSeen(true)
      timer = window.setTimeout(() => setSettled(true), 150)
    })
    watch.observe(box.current!)
    return () => { clearTimeout(timer); watch.disconnect() }
  }, [idle])
  return { box, seen, settled }
}
