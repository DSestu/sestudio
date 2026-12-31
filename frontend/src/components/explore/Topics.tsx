import { useEffect, useRef, useState } from 'react'
import type { SeasonCard, Topic } from '../../api'
import { fetchTopic, fetchTopicIdeas } from '../../api'
import { recentYouTube } from '../../creatorsFeed'
import { addTopic, removeTopic, sameTopic, useTopics } from '../../creatorsPrefs'
import { useList } from '../../useList'
import { useModalBack } from '../../useModalBack'
import { useWatchState } from '../../watchState'
import { Segmented } from '../PageHeader'
import ResponsiveModal from '../ResponsiveModal'
import { STRIP_CARD } from '../VideoGrid'
import { GroupVideos, OpenGroup, TileRow, Tiles, type TileSpec } from './ExploreRow'

// The user's subjects (docs/SPEC-youtube-explore.md §2.5).

/** Suggestions fill the row up to this many tiles, "Add a topic" being the fourth. */
const FILL = 3

/** Subjects suggested by what was watched, without those already added; null while they load. */
function useIdeas(): Topic[] | null {
  const watched = recentYouTube(useWatchState()).slice(0, 40).map(e => ({ page_url: e.page_url, title: e.title || e.series }))
  const ideas = useList(watched.length ? `ideas:${watched[0].page_url}` : null, () => fetchTopicIdeas(watched))
  const topics = useTopics()
  if (!ideas) return watched.length ? null : []
  return ideas.filter(i => !topics.some(t => sameTopic(t.name, i.name)))
}

const tile = (t: Topic, detail?: string): TileSpec => ({ id: t.name, name: t.name, thumbnail: t.thumbnail, detail })

export function TopicsRow({ onOpen, onSeeAll }: { onOpen: (name: string) => void; onSeeAll: () => void }) {
  const topics = useTopics()
  const ideas = useIdeas()
  // Suggestions arriving before "Add a topic" would push a phone's row along with it.
  const tiles = ideas || topics.length >= FILL
    ? [...topics.map(t => tile(t)), ...(ideas ?? []).slice(0, Math.max(0, FILL - topics.length)).map(t => tile(t, 'Suggested'))]
    : null
  return (
    <TileRow title="Your topics" tiles={tiles} onPick={t => onOpen(t.name)} onSeeAll={onSeeAll}>
      {topics.length <= FILL && <AddTile ideas={ideas ?? []} onAdded={onOpen} />}
    </TileRow>
  )
}

/** Every topic, and what else might be one. */
export function AllTopics({ onOpen, onBack }: { onOpen: (name: string) => void; onBack: () => void }) {
  const topics = useTopics()
  const ideas = useIdeas() ?? []
  return (
    <OpenGroup title="Your topics" onBack={onBack}>
      <Tiles all tiles={[...topics.map(t => tile(t)), ...ideas.map(t => tile(t, 'Suggested'))]} onPick={t => onOpen(t.name)}>
        <AddTile all ideas={ideas} onAdded={onOpen} />
      </Tiles>
    </OpenGroup>
  )
}

function AddTile({ ideas, onAdded, all = false }: { ideas: Topic[]; onAdded: (name: string) => void; all?: boolean }) {
  const [asking, setAsking] = useState(false)
  return (
    <li className={`min-w-0 ${all ? '' : `${STRIP_CARD} lg:w-auto`}`}>
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="flex w-full aspect-video flex-col items-center justify-center gap-1.5 rounded-box border border-dashed border-base-content/25 text-sm text-base-content/70 transition-colors hover:border-base-content/50 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Add a topic
      </button>
      {asking && <AddTopic ideas={ideas} onClose={() => setAsking(false)} onAdded={onAdded} />}
    </li>
  )
}

function AddTopic({ ideas, onClose, onAdded }: { ideas: Topic[]; onClose: () => void; onAdded: (name: string) => void }) {
  useModalBack(true, onClose)
  const [name, setName] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  const add = (topic: Topic) => {
    addTopic(topic)
    onClose()
    // After the closing dialog has taken its step off the history.
    setTimeout(() => onAdded(topic.name.trim()), 50)
  }
  return (
    <ResponsiveModal onClose={onClose} boxClassName="max-w-md">
      <h3 className="text-lg font-semibold tracking-tight">Add a topic</h3>
      <p className="mt-1 text-sm text-base-content/60">A game, a person or a subject. Precise names work best.</p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={e => { e.preventDefault(); if (name.trim()) add({ name, thumbnail: '' }) }}
      >
        <input
          ref={field}
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={80}
          aria-label="Topic"
          placeholder="GTA 6"
          className="input input-bordered min-w-0 flex-1"
        />
        <button type="submit" disabled={!name.trim()} className="btn btn-primary">Add</button>
      </form>
      {ideas.length > 0 && (
        <>
          <p className="mt-5 mb-2 text-xs text-base-content/60">From what you watched</p>
          <div className="flex flex-wrap gap-2">
            {ideas.map(i => (
              <button key={i.name} type="button" onClick={() => add(i)} className="btn btn-sm rounded-full border-base-300 bg-base-300/60 font-medium">{i.name}</button>
            ))}
          </div>
        </>
      )}
    </ResponsiveModal>
  )
}

const WHOSE = [{ id: 'all', label: 'Everyone' }, { id: 'mine', label: 'My channels' }] as const
type Whose = (typeof WHOSE)[number]['id']

/** A topic's videos, from everyone or from the followed channels only. */
export function TopicPage({ name, onOpen, onBack }: { name: string; onOpen: (card: SeasonCard) => void; onBack: () => void }) {
  const [whose, setWhose] = useState<Whose>('all')
  const videos = useList(`topic:${whose}:${name.toLowerCase()}`, () => fetchTopic(name, whose))
  const topic = useTopics().find(t => sameTopic(t.name, name))
  const picture = videos?.[0]?.thumbnail ?? ''

  // A topic added by its name gets its picture from its first video.
  useEffect(() => {
    if (topic && !topic.thumbnail && picture) addTopic({ name: topic.name, thumbnail: picture })
  }, [topic, picture])

  return (
    <OpenGroup
      title={topic?.name ?? name}
      onBack={onBack}
      aside={
        <>
          <button
            type="button"
            onClick={() => (topic ? removeTopic(topic) : addTopic({ name, thumbnail: picture }))}
            className={`btn btn-sm ${topic ? 'btn-ghost text-base-content/70' : 'btn-primary'}`}
          >
            {topic ? 'Remove topic' : 'Add to your topics'}
          </button>
          <div className="w-full sm:ml-auto sm:w-64"><Segmented tabs={[...WHOSE]} tab={whose} onTab={setWhose} /></div>
        </>
      }
    >
      <GroupVideos
        videos={videos}
        onOpen={onOpen}
        empty={whose === 'mine' ? `Your channels have nothing on “${name}”.` : `YouTube has nothing to show on “${name}” right now.`}
      />
    </OpenGroup>
  )
}
