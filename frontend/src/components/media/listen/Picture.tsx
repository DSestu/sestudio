import { useEffect, useRef, useState } from 'react'
import { ribbonsOf, shapeOf, type RibbonFile } from '../../../api'
import { bandsIn, levels, pictured } from '../../../listen'
import Ribbon from './Ribbon'

/** Shapes are asked for one at a time: the server reads a whole file to know one. */
let turn: Promise<unknown> = Promise.resolve()
function shapeInTurn(storage: string, path: string, wanted: () => boolean): Promise<string> {
  const mine = turn.then(() => (wanted() ? shapeOf(storage, path) : ''))
  turn = mine.catch(() => {})
  return mine
}

/** What stands for a folder of audio (docs/SPEC-media-listen.md §11): the ribbon of the
 *  file to go on with, else of the first one read, else the shape of its sound. */
export default function Picture({ storage, folder, path, at = 0, className = 'aspect-video w-full', ribbon = 'h-2/5' }: {
  storage: string
  folder: string
  /** The file it goes on with. */
  path: string
  at?: number
  className?: string
  /** The height of the ribbon in it. */
  ribbon?: string
}) {
  const box = useRef<HTMLSpanElement>(null)
  const [drawn, setDrawn] = useState<{ file: RibbonFile; bands: number[][]; shape?: number[] } | null>(null)
  useEffect(() => {
    let gone = false
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      seen.disconnect()
      ribbonsOf(storage, folder).then(async files => {
        const file = pictured(files, path)
        if (file) { if (!gone) setDrawn({ file, bands: bandsIn(file) }); return }
        const shape = levels(await shapeInTurn(storage, path, () => !gone))
        const plain = files.find(f => f.path === path)
        if (!gone && plain && shape.length) setDrawn({ file: plain, bands: [], shape })
      }).catch(() => { /* its frame stays empty */ })
    }, { rootMargin: '200px' })
    seen.observe(box.current!)
    return () => { gone = true; seen.disconnect() }
  }, [storage, folder, path])
  return (
    <span ref={box} aria-hidden="true" className={`pointer-events-none flex items-center bg-base-300 px-[6%] ${className}`}>
      {drawn && (
        <Ribbon
          {...drawn} read={drawn.file.read} duration={drawn.file.duration} at={at > 0 && drawn.file.path === path ? at : undefined}
          dim={at > 0 && drawn.file.path === path} label="" className={`w-full ${ribbon}`}
        />
      )}
    </span>
  )
}
