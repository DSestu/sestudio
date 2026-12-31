import Layer from './Layer'
import ToastBar from './ToastBar'
import PlayerBar from './PlayerBar'
import { useSyncExternalStore } from 'react'
import { getNote, subscribe } from './toast'
import { useLayerMounted, useMusicHost } from './player'

/** One region that stays mounted, so a screen reader hears every toast (the toast itself mounts with its text, which is not announced reliably). */
function Announcer() {
  const n = useSyncExternalStore(subscribe, getNote)
  return <div aria-live="polite" className="sr-only">{n && <span key={n.id}>{n.text}{n.undo ? ', Undo available' : ''}</span>}</div>
}

/** Everything the music player adds to the app shell: the sound, the bar and the layer. The bar stays under the layer: it grows out of it and shrinks back into it. */
export default function MusicPlayer({ onMusicPage, under }: {
  onMusicPage: boolean
  /** An audio file's page covers the bar. */
  under: boolean
}) {
  useMusicHost()
  const layer = useLayerMounted()
  return (
    <>
      <div className="contents" inert={under}><PlayerBar onMusicPage={onMusicPage} /></div>
      <Announcer />
      {layer ? <Layer /> : <ToastBar overDock />}{/* the layer carries the toast once it is mounted; before, nothing would show an Undo */}
    </>
  )
}
