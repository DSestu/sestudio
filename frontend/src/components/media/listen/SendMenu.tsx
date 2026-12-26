import { useEffect, useRef, useState } from 'react'
import { downloadedFileUrl, listRenderers, type Renderer } from '../../../api'
import { mediaKey } from '../../../browsePath'
import { castSetVolume, describeCastError, loadCast, useCastState } from '../../../cast'
import { askCast } from '../../../castLock'
import { dlnaSetVolume, useDlnaState } from '../../../dlnaControl'
import { bringBack, sendTo, stopScreen, type Listening } from '../../../listenPlayer'
import { endCastPass } from '../../../privateMode'
import type { Screen } from '../../../soundOnTv'
import { useMedia } from '../../../useMedia'
import { useModalBack } from '../../../useModalBack'
import BottomSheet from '../../watch/BottomSheet'
import Popover from '../../watch/Popover'
import { Label } from '../../watch/SoundChoices'
import { Icon } from './icons'

const ROW = 'flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left hover:bg-white/8 disabled:opacity-50'

/** Send the sound to a TV or a speaker; the words stay here (docs/SPEC-media-listen.md §7). */
export default function SendMenu({ file }: { file: Listening }) {
  const [open, setOpen] = useState(false)
  const [pt, setPt] = useState('')
  const button = useRef<HTMLButtonElement>(null)
  const phone = !useMedia('(min-width: 768px)')
  const { screen } = file

  async function show() {
    // A private file asks before anything about TVs opens.
    const given = screen ? '' : await askCast({ url: downloadedFileUrl(mediaKey(file.storage, file.path)), name: file.title })
    if (given === null) return
    setPt(given)
    setOpen(true)
  }
  /** *used*: a TV reads the file with the pass. */
  function close(used = false) {
    setOpen(false)
    if (!used) endCastPass(pt)
    setPt('')
  }
  useModalBack(open && phone, () => close())

  const title = screen ? `On ${screen.device}` : 'Play on'
  const body = <div className="text-[13px] max-md:-mx-3">
    {!phone && <h2 className="px-3 text-base font-semibold tracking-tight">{title}</h2>}
    {screen ? <There screen={screen} onDone={() => close(true)} /> : <Pick pt={pt} onSent={() => close(true)} />}
  </div>
  return <>
    <button
      ref={button} type="button" aria-label={screen ? `Playing on ${screen.device}` : 'Play on a TV or a speaker'} title={screen ? `Playing on ${screen.device}` : 'Play on a TV or a speaker'}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : void show())}
      className={`grid size-11 shrink-0 place-items-center rounded-xl hover:bg-white/8 ${screen ? 'text-primary' : ''}`}
    >
      <Icon name="send" />
    </button>
    {phone
      ? <BottomSheet title={title} open={open} onClose={() => close()}>{body}</BottomSheet>
      : <Popover open={open} onClose={() => close()} anchor={button} own label={title} id="listen-send" className="w-80 px-2 pt-3.5 pb-2">{body}</Popover>}
  </>
}

function Pick({ pt, onSent }: { pt: string; onSent: () => void }) {
  const [tvs, setTvs] = useState<Renderer[] | null>(null)
  const [chromecast, setChromecast] = useState(false)
  const [busy, setBusy] = useState<Screen | null>(null)
  const [step, setStep] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let here = true
    void loadCast().then(ok => { if (here) setChromecast(ok) })
    listRenderers().then(found => { if (here) setTvs(found) }, () => { if (here) setTvs([]) })
    return () => { here = false }
  }, [])

  async function send(to: Screen) {
    setBusy(to)
    setError('')
    setStep('')
    try {
      await sendTo(to, pt, setStep)
      onSent()
    } catch (e) {
      setError(describeCastError(e))
    } finally {
      setBusy(null)
    }
  }
  const row = (to: Screen) => (
    <button key={to.udn ?? to.on} type="button" disabled={!!busy} onClick={() => void send(to)} className={ROW}>
      <span className="min-w-0 flex-1 truncate">{to.device}</span>
      {busy?.device === to.device && <span className="loading loading-spinner loading-xs" aria-label="Sending" />}
    </button>
  )
  return <>
    <p className="px-3 pb-1 text-base-content/75">The words stay here, and follow.</p>
    {chromecast && row({ on: 'chromecast', device: 'Chromecast' })}
    {tvs?.map(t => row({ on: 'dlna', device: t.name, udn: t.udn }))}
    <p role="status" className="px-3 text-base-content/75 [&:not(:empty)]:py-2">
      {step || (tvs === null ? 'Looking for TVs…' : !tvs.length && !chromecast ? 'No TV or speaker was found on this network.' : '')}
    </p>
    {error && <p role="alert" className="px-3 py-2 text-error">{error}</p>}
  </>
}

function There({ screen, onDone }: { screen: Screen; onDone: () => void }) {
  const cast = useCastState(), dlna = useDlnaState()
  const { volume, muted } = screen.on === 'dlna' ? dlna : cast
  // While it is dragged; a TV is only told once it is let go.
  const [drag, setDrag] = useState<number | null>(null)
  const shown = drag ?? (muted ? 0 : volume)
  const set = (v: number) => { if (screen.on === 'dlna') void dlnaSetVolume(v); else castSetVolume(v) }
  const letGo = () => { if (drag !== null) { set(drag); setDrag(null) } }
  return <>
    <div className="px-3 pb-2">
      <Label>Volume</Label>
      <input
        type="range" min={0} max={1} step={0.01} value={shown} aria-label="Volume" aria-valuetext={`${Math.round(shown * 100)}%`}
        onChange={e => setDrag(Number(e.target.value))} onPointerUp={letGo} onKeyUp={letGo} onBlur={letGo}
        className="range range-primary range-sm mt-2 w-full"
      />
    </div>
    <button type="button" className={ROW} onClick={() => { bringBack(); onDone() }}>Go on here</button>
    <button type="button" className={`${ROW} text-error`} onClick={() => { stopScreen(); onDone() }}>Stop</button>
  </>
}
