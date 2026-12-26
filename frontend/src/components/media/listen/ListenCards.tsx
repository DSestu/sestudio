import { goingOn, titleOf, type AudioFolder, type Opening } from '../../../listen'
import { count, timeLeft } from '../../../mediaItems'
import { useSentence } from '../../../useSentence'
import { fileKey, type WatchEntry } from '../../../watchState'
import MediaCard from '../../MediaCard'
import ContinueCard from '../ContinueCard'
import Picture from './Picture'

type Watched = Record<string, WatchEntry>

/** A folder of audio on Watch's Listen shelf. */
export function FolderCard({ folder, watched, label, away, onOpen }: {
  folder: AudioFolder
  watched: Watched
  /** What files loose at the top of a storage are called. */
  label: string
  away?: string
  onOpen: () => void
}) {
  const { path, kind, at } = goingOn(folder, watched)
  const n = folder.files.length
  return (
    <MediaCard item={{
      key: folder.key,
      title: folder.name || label,
      subtitle: [count(n, 'file'), kind === 'resume' && titleOf(path)].filter(Boolean).join(' · '),
      poster_url: '',
      picture: <Picture storage={folder.storage} folder={folder.path} path={path} at={at} />,
      away,
      onClick: onOpen,
    }} />
  )
}

/** The same in Continue: the last sentence heard, and one tap to go on. */
export function GoOnCard({ folder, opening: { path, kind, at }, watched, label, onPlay }: {
  folder: AudioFolder
  opening: Opening
  watched: Watched
  label: string
  onPlay: () => void
}) {
  const sentence = useSentence({ storage: folder.storage, folder: folder.path, path, private: folder.private }, at)
  const entry = watched[fileKey(folder.storage, path)]
  return (
    <ContinueCard
      name={folder.name || label}
      detail={sentence || (kind === 'next' ? `Next: ${titleOf(path)}` : [titleOf(path), entry && timeLeft(entry)].filter(Boolean).join(' · '))}
      picture={<Picture storage={folder.storage} folder={folder.path} path={path} at={at} className="absolute inset-0 pb-[22%]" ribbon="h-1/2" />}
      onPlay={onPlay}
    />
  )
}
