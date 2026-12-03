import { Term } from '../Term'
import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ResponsiveModal from '../../ResponsiveModal'
import { folderName, type MusicTrack } from '../../../musicLibrary'
import type { LibraryStatus } from '../../../musicLibraries'
import { applyPreset, useColour, useGrouping } from '../../../musicGrouping'
import { useMusicQueue } from '../../../musicQueue'
import type { Summary } from '../../../musicMeta'
import { currentParams, patchParams } from '../../../nav'
import { useModalBack } from '../../../useModalBack'
import { itemsOf, type PlaylistNode } from '../../../musicPlaylists'
import { toast } from '../toast'
import { totalTime } from '../format'
import { clearSelection, idsIn, useSelection } from './selection'
import { openPlayer, playAll, playFrom } from '../player'
import { addTracks, nextIndex, queueEnd, shuffled } from '../adding'
import { addPayload } from '../../../musicQueue'
import { openFitsFor } from '../../../musicFits'
import { trackColor, type Colour } from './sigil'
import Explorer from './Explorer'
import type { TreeHandlers } from './ExplorerTree'
import { factsFrom, type Facts } from './facts'
import { DIMS, findNode, treeOf, type GroupNode, type Grouping } from './grouping'
import { Ic } from './icons'
import Tape from './Tape'
import { BLEND_CAP, useBlendOrder } from './blendOrder'
import BlendBy from './BlendBy'
import PlaylistBoard, { JoinFix, SwapFor } from './PlaylistBoard'
import { addTo, removeItems, usePlaylistView } from './playlistEdit'
import TapeBar, { type Order, type Shape } from './TapeBar'
import type { TapeGroup } from './tapeLayout'
import { LINK_RE, useMusicQuery } from '../../../musicQuery'
import { isEmpty, matches, parseQuery } from './searchWords'
import HoverCard from './HoverCard'
import { useHoverCard } from './useHoverCard'
import Orbit from './Orbit'
import TrackInfo from './TrackInfo'
import { PlayAsFlowAt } from '../flows/PlayAsFlow'
import type { Source } from '../../../flowSources'
import { setMusicQuery } from '../../../musicQuery'

/** Sound words a phone can try with one tap (§2.3). */
const QUICK_WORDS = ['dark', 'floating', '128', '172']

// The Music page as one surface (SPEC-music-library §2.1): explorer · centre · right column,
// three columns that scroll on their own on desktop; stacked on a phone, the explorer sliding in.

export default function MusicSurface({ all, libraries, get, v, wide, right, openList: pickedList, draft, onSaveDraft, onOpenDraft, onCloseList, onList, onNewList, onFlow, onFlows, onAddLibrary, centreView, rightTop }: {
  all: MusicTrack[]
  libraries: LibraryStatus[]
  get: (id: string) => Summary | undefined
  /** Bumps when summaries land, so the tree regroups. */
  v: number
  wide: boolean
  /** The Fits panel when one is open, else the track info. */
  right?: ReactNode
  /** The playlist open on the board (`?pl=`), in the centre under the tape. */
  openList?: PlaylistNode
  /** The Queue: an unsaved playlist that takes the open playlist's place when none is open. */
  draft?: PlaylistNode
  onSaveDraft: () => void
  /** A phone opens the Queue as its own page. */
  onOpenDraft: () => void
  onCloseList: () => void
  onList: (id: string) => void
  onNewList: () => void
  onFlow: (id: string) => void
  onFlows: () => void
  onAddLibrary: () => void
  /** Flows or Mixes, opened from the explorer, in place of the tape and the playlist. */
  centreView?: { label: string; node: ReactNode; onClose: () => void }
  /** Above the track info in the right column; while it has content (a list's Fits) the track info hides. */
  rightTop?: ReactNode
}) {
  const grouping = useGrouping()
  // The board shows the open playlist, else the Draft; drops go there.
  const openList = pickedList ?? draft
  // + goes to the open playlist, else to what plays (the Queue) or the Draft, as the Explorer's chip says.
  const [target, setTarget] = useState<'queue' | 'draft'>(() => { try { return localStorage.getItem(TARGET_KEY) === 'draft' ? 'draft' : 'queue' } catch { return 'queue' } })
  const switchTarget = () => {
    const t = target === 'queue' ? 'draft' : 'queue'
    setTarget(t)
    try { localStorage.setItem(TARGET_KEY, t) } catch { /* private mode: this visit only */ }
  }
  const addList = pickedList ?? (target === 'draft' ? draft : undefined)
  const addLabel = addList?.name ?? 'Queue'
  const byId = useMemo(() => new Map(all.map(t => [t.id, t])), [all])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `v` stands for the summaries behind `get`
  const facts = useMemo(() => factsFrom(get, byId), [get, byId, v])
  const tree = useMemo(() => treeOf(all, grouping, facts), [all, grouping, facts])
  // The source is a node of the tree; old links (§4: ?al= ?ar= ?lib= ?genre=) name one too.
  const [sourceKey, setSourceKey] = useState(() => {
    const p = currentParams()
    const al = p.get('al')
    if (al) return folderName(al.slice(al.indexOf('|') + 1))
    return p.get('ar') ?? p.get('genre') ?? p.get('lib') ?? p.get(grouping.files ? 'dir' : 'grp') ?? ''
  })
  useEffect(() => {
    const p = currentParams()
    const preset = p.get('al') ? 'album' : p.get('ar') ? 'artist' : p.get('lib') ? 'files' : p.get('genre') ? 'genre' : undefined
    if (!preset) return
    applyPreset(preset)
    patchParams({ al: undefined, ar: undefined, lib: undefined, genre: undefined })
  }, [])
  // A node the grouping no longer has (the grouping changed under it) means the whole library.
  const source = sourceKey ? findNode(tree, sourceKey) : undefined
  useEffect(() => { patchParams({ grp: source && !grouping.files ? source.key : undefined, dir: source && grouping.files ? source.key : undefined }) }, [source, grouping.files])
  const [browse, setBrowse] = useState(false)
  useModalBack(browse && !wide, () => setBrowse(false))
  const queue = useMusicQueue()
  const playingId = queue.items[queue.current]?.track_id
  const colour = useColour()
  // Search (§2.3): the words narrow the tape live; the explorer goes flat.
  const text = useMusicQuery()
  const query = useMemo(() => parseQuery(LINK_RE.test(text.trim()) ? '' : text), [text])
  const searching = !isEmpty(query)
  const matched = useMemo(() => (searching ? all.filter(t => matches(t, facts, query)) : all), [all, facts, query, searching])
  // The explorer's tree cut to the sound words; its name words narrow it in place.
  const soundTree = useMemo(() => {
    const sounds = { ...query, terms: [] }
    return isEmpty(sounds) ? undefined : treeOf(all.filter(t => matches(t, facts, sounds)), grouping, facts)
  }, [all, facts, query, grouping])
  const base = source?.all ?? all
  const inView = useMemo(() => (searching ? base.filter(t => matches(t, facts, query)) : base), [base, facts, query, searching])
  const viewTree = useMemo(() => (source || searching ? treeOf(inView, grouping, facts) : tree), [source, searching, inView, tree, grouping, facts])
  const groups = useMemo(() => tapeGroupsOf(viewTree, grouping), [viewTree, grouping])
  // A source (folder, album, artist...) opens in Best blend, the whole library Grouped; Best blend asks the server for the order and the joins.
  const [order, setOrder] = useState<Order>(sourceKey ? 'blend' : 'grouped')
  const [shape, setShape] = useState<Shape>('Arc')
  const sourceName = source ? source.name : 'Whole library'
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new source opens in its default order
  useEffect(() => { setOrder(sourceKey ? 'blend' : 'grouped') }, [sourceKey])
  const blend = useBlendOrder(order === 'blend' ? inView.slice(0, BLEND_CAP) : undefined, shape)
  const blendGroups = useMemo<TapeGroup[] | undefined>(() => blend && [{ key: 'blend', head: `Best blend · ${shape}`, name: sourceName, tracks: blend.tracks }], [blend, shape, sourceName])
  const [selectedId, setSelectedId] = useState<string>()
  // A phone's tapped track opens a sheet: 'main' (Play, Play next, Queue) or 'details' (today's track info).
  const [sheet, setSheet] = useState<'main' | 'details' | null>(null)
  useModalBack(sheet !== null && !wide, () => setSheet(null))
  const [fillRef, fillStyle] = useFillHeight(wide)
  const [door, setDoor] = useState<{ at: DOMRect; name: string; source: Source } | null>(null)
  const picked = idsIn(useSelection(), 'tape')
  // A phone's ⋯ on an Explorer group: its actions in a sheet.
  const [groupSheet, setGroupSheet] = useState<{ name: string; tracks: MusicTrack[]; key: string } | null>(null)
  useModalBack(groupSheet !== null && !wide, () => setGroupSheet(null))
  const h: TreeHandlers = {
    sourceKey,
    facts,
    colour,
    playingId,
    hoverProps: t => hc.props(t),
    onFlowDoor: (n, at) => setDoor({ at, name: n.name, source: n.kind === 'genre' ? { kind: 'genre', value: n.name, rule: 'lean' } : n.kind === 'library' ? { kind: 'library', value: n.all[0]?.library ?? n.name, label: n.name, rule: 'only' } : { kind: n.kind === 'artist' ? 'artist' : 'album', value: n.name, rule: 'only' } }),
    onOpen: n => { setSourceKey(n.key); setBrowse(false) },
    addTo: addLabel,
    onTarget: pickedList ? undefined : switchTarget,
    onAdd: (ts, label) => { if (addList) void addTo(addList, ts, label); else void queueEnd(ts, label) },
    onPlay: ts => void playAll(ts),
    // A phone taps a track into the Queue (▶ plays it now); a desktop click plays from it.
    onTrack: (t, list) => { if (wide) void playFrom(list, t); else void queueEnd([t]) },
    ...(!wide && { onMore: n => setGroupSheet({ name: n.name, tracks: n.all, key: n.key }), onPlayTrack: (t, list) => { setBrowse(false); void playFrom(list, t) } }),
  }
  const onGroup = {
    play: (ts: MusicTrack[]) => void playAll(ts),
    shuffle: (ts: MusicTrack[]) => void playAll(shuffled(ts)),
    queue: (ts: MusicTrack[], name: string) => void queueEnd(ts, name),
  }
  const hc = useHoverCard()
  const focusTrack = (selectedId && byId.get(selectedId)) || (playingId && byId.get(playingId)) || undefined
  const view = usePlaylistView(openList, byId)
  // The tape folds to its minimap to give the open list the room (SPEC-music-queue-room, desktop):
  // by itself on the session's first add and on a click into the list; a fold by hand is remembered.
  const [foldPick, setFoldPick] = useState(() => { try { return localStorage.getItem(FOLD_KEY) === '1' } catch { return false } })
  const fold = (on: boolean, byHand = false) => {
    setFoldPick(on)
    if (byHand) try { localStorage.setItem(FOLD_KEY, on ? '1' : '0') } catch { /* private mode: this visit only */ }
  }
  const foldable = wide && !!openList
  const folded = foldable && foldPick
  const listLen = view.tracks.length
  const lastLen = useRef(listLen)
  useEffect(() => {
    const grew = listLen > lastLen.current && lastLen.current > 0
    lastLen.current = listLen
    if (!grew || !foldable) return
    try { if (sessionStorage.getItem(FOLD_KEY)) return; sessionStorage.setItem(FOLD_KEY, '1') } catch { /* fold anyway */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first add of a session folds the tape
    setFoldPick(true)
  }, [listLen, foldable])
  // Opening something or searching brings the tape back.
  const shownView = useRef(`${sourceKey}|${text}`)
  useEffect(() => {
    const now = `${sourceKey}|${text}`
    if (now === shownView.current) return // the first render keeps a remembered fold
    shownView.current = now
    setFoldPick(false) // a new view unfolds the tape
  }, [sourceKey, text])
  const inSet = useMemo(() => new Set(openList ? itemsOf(openList).map(i => i.track_id) : []), [openList])
  // + on a track: in the open playlist, or out of it again.
  const toggleOne = (t: MusicTrack) => {
    const item = openList && itemsOf(openList).find(i => i.track_id === t.id)
    if (openList && item) void removeItems(openList, [item.item_id])
    else if (openList) void addTo(openList, [t], t.title)
    else toast('Open a playlist, or start a New playlist, to add tracks')
  }
  // A join of the playlist asked for its Fix panel; it belongs to that playlist only.
  const [join, setJoin] = useState<{ pl: string; key: string } | null>(null)
  const openJoin = openList && join?.pl === openList.id ? join.key : null
  const sel = useSelection()
  const rowSelected = !!(openList && selectedId && idsIn(sel, 'set').has(selectedId) && view.rows.some(r => r.track.id === selectedId))
  const rightColumn = openList && openJoin ? (
    <JoinFix node={openList} view={view} openJoin={openJoin} facts={facts} colour={colour} byId={byId} onClose={() => setJoin(null)} />
  ) : focusTrack ? (
    <>
      <TrackInfo
        track={focusTrack} selected={!!selectedId} facts={facts} colour={colour} libraries={libraries}
        onClear={() => setSelectedId(undefined)} onPlay={() => void playFrom(inView.some(t => t.id === focusTrack.id) ? inView : [focusTrack], focusTrack)}
        action={{ label: `${inSet.has(focusTrack.id) ? 'Remove from' : 'Add to'} ${openList?.name ?? 'playlist'}`, onClick: () => toggleOne(focusTrack), remove: inSet.has(focusTrack.id) }}
      />
      {rowSelected && openList
        ? <SwapFor node={openList} view={view} trackId={focusTrack.id} library={all} facts={facts} onDone={() => setSelectedId(undefined)} />
        : <Orbit focus={focusTrack} all={all} facts={facts} get={get} colour={colour} inSet={inSet} onFocus={t => setSelectedId(t.id)} onAdd={toggleOne} />}
    </>
  ) : <p className="p-4 text-xs text-base-content/65">Select a track to see its details here.</p>
  const explorer = (
    <Explorer tree={tree} total={all.length} libraries={libraries} h={h} dir={grouping.files ? source : undefined}
      onList={onList} onNewList={onNewList} onFlow={onFlow} onFlows={onFlows} onAddLibrary={onAddLibrary} onClose={wide ? undefined : () => setBrowse(false)}
      query={query} soundTree={soundTree} matched={matched} />
  )
  const kindLabel = source ? (source.kind === 'folder' || source.kind === 'library' ? 'Folder' : source.kind === 'all' ? '' : DIMS[source.kind].label) : ''
  const quick = !wide && (
    <>
      {/* The phone's search bar is the explorer's box: a tap opens it with the keyboard up. */}
      <button onClick={() => setBrowse(true)} className="input flex w-full items-center gap-2 text-left">
        <Ic name="search" size={15} className="shrink-0 text-base-content/65" />
        <span className={`min-w-0 flex-1 truncate ${text ? '' : 'text-base-content/65'}`}>{text || 'Search or paste a link'}</span>
      </button>
      <div role="group" aria-label="Quick" className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {QUICK_WORDS.map(w => <button key={w} onClick={() => setMusicQuery(w)} className="btn btn-ghost btn-sm shrink-0 rounded-full bg-white/6">{/^\d+$/.test(w) ? `${w} BPM` : w}</button>)}
      </div>
    </>
  )
  // A phone with a playlist open shows only that playlist (SPEC-blend-playlists P1); the tape and the right column are for the library.
  const phoneList = !wide && !!pickedList
  const [blendSignal, setBlendSignal] = useState(0)
  const centre = centreView ? (
    <>
      {quick}
      <div className="flex items-center gap-2 px-1">
        <h2 className="text-sm font-semibold">{centreView.label}</h2>
        <span className="flex-1" />
        <button onClick={centreView.onClose} className="btn btn-ghost btn-sm gap-1 rounded-xl"><Ic name="close" size={12} width={2.4} />Back to the library</button>
      </div>
      {centreView.node}
    </>
  ) : phoneList ? (
    <>
      <BlendBy joins={view.joins} score={view.res?.score} hasSet={view.tracks.length > 1} sheet bar={false} signal={blendSignal} noun="playlist" />
      <PlaylistBoard node={pickedList} view={view} byId={byId} wide={wide} facts={facts} colour={colour} openJoin={openJoin} onJoin={k => setJoin(k ? { pl: pickedList.id, key: k } : null)} onSave={pickedList.draft ? onSaveDraft : undefined}
        onSelect={t => setSelectedId(t.id)} onClose={onCloseList} onBlendBy={() => setBlendSignal(n => n + 1)} />
    </>
  ) : (
    <>
      {quick}
      {(openList?.blend || order === 'blend') && <BlendBy joins={openList ? view.joins : blend?.joins} score={openList ? view.res?.score : blend?.score} hasSet={openList ? view.tracks.length > 1 : !!blend} sheet={!wide} noun={openList ? 'playlist' : 'list'} />}
      <TapeBar
        source={source ? { kind: kindLabel, name: source.name } : searching ? { kind: 'Search', name: text.trim() } : undefined}
        onClearSource={() => (source ? setSourceKey('') : setMusicQuery(''))}
        tracks={inView} grouping={grouping} order={order} onOrder={setOrder} shape={shape} onShape={setShape} colour={colour} facts={facts}
        blendLine={order === 'blend' ? (blend ? `${blend.score} blend · ${blend.rough} rough ${blend.rough === 1 ? 'join' : 'joins'}${inView.length > BLEND_CAP ? ` · first ${BLEND_CAP}` : ''}` : 'ordering…') : undefined}
        onAddAll={() => h.onAdd(inView, sourceName)} onPlayAll={() => void playAll(order === 'blend' && blend ? blend.tracks : inView)} addLabel={addLabel} wide={wide}
      >
        {picked.size > 1 && (
          <span className="flex h-8 items-center gap-1 rounded-[10px] bg-primary/15 pl-3 pr-1 text-xs text-primary">
            <b>{picked.size}</b> selected · drag them, or
            <button onClick={() => { h.onAdd(inView.filter(t => picked.has(t.id)), `${picked.size} tracks`); clearSelection() }} className="btn btn-xs rounded-lg">Add to {addLabel}</button>
            <button onClick={clearSelection} className="btn btn-ghost btn-xs rounded-lg">Clear</button>
          </span>
        )}
      </TapeBar>
      <Tape
        groups={order === 'blend' && blendGroups ? blendGroups : groups} facts={facts} colour={colour}
        joins={order === 'blend' ? blend?.joins : undefined} selectedId={selectedId} playingId={playingId}
        onSelect={t => { setSelectedId(t.id); if (!wide) setSheet('main') }} onPlay={t => void playFrom(order === 'blend' && blend ? blend.tracks : inView, t)} onGroup={onGroup} hoverProps={hc.props} picked={picked}
        folded={folded} onFold={foldable ? on => fold(on, true) : undefined}
      />
      {!wide ? (
        // A phone keeps what plays to one line under the tape (a tap opens the player), and the Draft to another while it has tracks.
        <>
          <UpNextLine />
          {openList && (view.tracks.length > 0 || target === 'draft') && <QueueLine node={openList} tracks={view.tracks} onOpen={onOpenDraft} onSave={onSaveDraft} />}
        </>
      ) : openList ? (
        <div className="contents" onPointerDownCapture={() => { if (foldable && !folded) fold(true) }}>
          <PlaylistBoard node={openList} view={view} byId={byId} wide={wide} facts={facts} colour={colour} selectedId={selectedId} openJoin={openJoin} onJoin={k => setJoin(k ? { pl: openList.id, key: k } : null)}
            onSelect={t => setSelectedId(t.id)} hoverProps={hc.props} onClose={onCloseList} onSave={openList.draft ? onSaveDraft : undefined} />
        </div>
      ) : (
        <p className="rounded-2xl bg-white/4 p-4 text-center text-xs text-base-content/65">Open a playlist from the explorer, or start a <button onClick={onNewList} className="underline">New playlist</button>, {wide ? 'and drag tracks from the tape into it.' : 'then tap a track and + to add it.'}</p>
      )}
      {hc.hover && <HoverCard hover={hc.hover} facts={facts} colour={colour} />}
    </>
  )
  const doorPop = door && <PlayAsFlowAt at={door.at} name={door.name} source={door.source} byId={byId} onClose={() => setDoor(null)} onFlows={() => { setDoor(null); onFlows() }} />
  if (!wide) {
    return (
      <div className="flex flex-col gap-3">
        {centre}
        {sheet && !phoneList && focusTrack && createPortal(
          <ResponsiveModal onClose={() => setSheet(null)} boxClassName="flex flex-col gap-3">
            {sheet === 'details' ? <>{rightColumn}<button onClick={() => setSheet('main')} className="btn btn-ghost min-h-11">Back</button></> : (
              <TrackSheet
                t={focusTrack} facts={facts} loading={!get(focusTrack.id)} colour={colour} inSet={inSet.has(focusTrack.id)} listName={openList?.name ?? 'playlist'}
                onPlay={() => { setSheet(null); void playFrom(inView.some(x => x.id === focusTrack.id) ? inView : [focusTrack], focusTrack) }}
                onNext={() => { setSheet(null); void addTracks([{ library: focusTrack.library, track_id: focusTrack.id }], nextIndex(), `${focusTrack.title} plays next`) }}
                onQueue={() => void queueEnd([focusTrack])}
                onToggle={() => toggleOne(focusTrack)} onFits={() => openFitsFor(focusTrack.id)} onDetails={() => setSheet('details')} onClose={() => setSheet(null)}
              />
            )}
          </ResponsiveModal>,
          document.body,
        )}
        {groupSheet && createPortal(
          <ResponsiveModal onClose={() => setGroupSheet(null)} boxClassName="flex flex-col gap-3">
            <GroupSheet {...groupSheet} draft={openList?.name} done={() => setGroupSheet(null)}
              onPlay={ts => { setBrowse(false); onGroup.play(ts) }} onShuffle={ts => { setBrowse(false); onGroup.shuffle(ts) }}
              onNext={ts => void addTracks(addPayload(ts, 'append').tracks, nextIndex(), `${groupSheet.name} plays next`)}
              onQueue={ts => void queueEnd(ts, groupSheet.name)}
              onDraft={openList ? ts => void addTo(openList, ts, groupSheet.name) : undefined}
              onOpen={() => { setSourceKey(groupSheet.key); setBrowse(false) }} />
          </ResponsiveModal>,
          document.body,
        )}
        {doorPop}
        {browse && <ResponsiveModal onClose={() => setBrowse(false)} boxClassName="flex h-[82vh] flex-col p-0">{explorer}</ResponsiveModal>}
      </div>
    )
  }
  return (
    <div ref={fillRef} className="flex min-h-0 gap-4" style={fillStyle}>
      <aside aria-label="Explorer" className="w-80 shrink-0 overflow-hidden rounded-2xl bg-white/5">{explorer}</aside>
      <div className="scroll-thin flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto rounded-2xl">{centre}</div>
      <aside aria-label="Track details" className="scroll-thin w-85 shrink-0 overflow-y-auto rounded-2xl bg-white/5">
        {right ?? <>{rightTop}<div className="[[data-fits]:not(:empty)~&]:hidden">{rightColumn}</div></>}
      </aside>
      {doorPop}
    </div>
  )
}



/** The phone's track sheet: who it is, its three facts, and the two taps that matter. */
function TrackSheet({ t, facts, loading, colour, inSet, listName, onPlay, onNext, onQueue, onToggle, onFits, onDetails, onClose }: {
  t: MusicTrack; facts: Facts; loading: boolean; colour: Colour; inSet: boolean; listName: string
  onPlay: () => void; onNext: () => void; onQueue: () => void; onToggle: () => void; onFits: () => void; onDetails: () => void; onClose: () => void
}) {
  const f = facts(t.id)
  const cell = (k: string, v?: string) => (
    <div className="min-w-0">
      <span className="block text-xs uppercase tracking-wider text-base-content/65">{k}</span>
      {loading ? <span className="mt-1 block h-4 w-14 animate-pulse rounded bg-white/10" /> : <b className="block truncate text-sm font-medium">{v ?? '?'}</b>}
    </div>
  )
  return (
    <>
      <div className="flex items-center gap-3">
        <span className="size-[52px] shrink-0 rounded-2xl" style={{ background: trackColor(f, colour) }} />
        <div className="min-w-0">
          <h2 className="truncate text-[17px] font-semibold tracking-tight">{t.title}</h2>
          <p className="truncate text-sm text-base-content/65">{[t.artist, t.album || t.albumName].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {cell('Tempo', f.bpm ? `${Math.round(f.bpm)} BPM` : undefined)}
        {cell('Key', f.key)}
        {cell('Mood', f.mood?.word)}
      </div>
      {/* What plays: now, next, or at the end (the sheet stays open to keep adding). */}
      <div className="grid grid-cols-3 gap-2">
        <button onClick={onPlay} className="btn btn-primary h-11 whitespace-nowrap rounded-xl px-2">Play</button>
        <button onClick={onNext} className="btn h-11 whitespace-nowrap rounded-xl px-2">Play next</button>
        <button onClick={onQueue} className="btn h-11 whitespace-nowrap rounded-xl px-2">Add to queue</button>
      </div>
      <div className="flex gap-2">
        <button onClick={onToggle} className="btn btn-ghost min-h-11 min-w-0 flex-1 gap-1 rounded-xl"><Ic name={inSet ? 'minus' : 'plus'} size={13} width={2.2} /><span className="truncate">{listName}</span></button>
        <span className="flex flex-1"><Term k="fits"><button onClick={onFits} className="btn btn-ghost min-h-11 w-full gap-1 rounded-xl">Fits next<Ic name="right" size={12} width={2} /></button></Term></span>
      </div>
      <button onClick={onDetails} className="btn btn-ghost min-h-11 gap-1 rounded-xl">All details<Ic name="right" size={12} width={2} /></button>
      <button onClick={onClose} className="btn btn-ghost min-h-11">Close</button>
    </>
  )
}

const FOLD_KEY = 'sestudio.tape.folded'
const TARGET_KEY = 'sestudio.music.addTarget'

/** A phone's ⋯ on an Explorer group: play it, or put it in the Queue or the Draft. */
function GroupSheet({ name, tracks, draft, done, onPlay, onShuffle, onNext, onQueue, onDraft, onOpen }: {
  name: string; tracks: MusicTrack[]; draft?: string; done: () => void
  onPlay: (ts: MusicTrack[]) => void; onShuffle: (ts: MusicTrack[]) => void; onNext: (ts: MusicTrack[]) => void; onQueue: (ts: MusicTrack[]) => void
  onDraft?: (ts: MusicTrack[]) => void; onOpen: () => void
}) {
  const secs = tracks.reduce((a, t) => a + t.duration, 0)
  const act = (f: (ts: MusicTrack[]) => void) => () => { done(); f(tracks) }
  return (
    <>
      <div className="min-w-0">
        <h2 className="truncate text-[17px] font-semibold tracking-tight">{name}</h2>
        <p className="text-sm text-base-content/65">{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {totalTime(secs)}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={act(onPlay)} className="btn btn-primary h-11 gap-1.5 rounded-xl"><Ic name="play" size={12} />Play</button>
        <button onClick={act(onShuffle)} className="btn h-11 gap-1.5 rounded-xl"><Ic name="shuffle" size={14} />Shuffle</button>
        <button onClick={act(onNext)} className="btn h-11 rounded-xl">Play next</button>
        <button onClick={act(onQueue)} className="btn h-11 rounded-xl">Add to queue</button>
      </div>
      {onDraft && <button onClick={act(onDraft)} className="btn btn-ghost min-h-11 gap-1 rounded-xl"><Ic name="plus" size={13} width={2.2} />Add to {draft}</button>}
      <button onClick={() => { done(); onOpen() }} className="btn btn-ghost min-h-11 gap-1 rounded-xl">Open on the tape<Ic name="right" size={12} width={2} /></button>
      <button onClick={done} className="btn btn-ghost min-h-11">Close</button>
    </>
  )
}

/** What plays after this track, as one line under the tape; a tap opens the player. */
function UpNextLine() {
  const q = useMusicQueue()
  const left = q.current >= 0 ? q.items.length - q.current - 1 : q.items.length
  if (!q.items.length) return null
  return (
    <button onClick={openPlayer} className="flex min-h-11 items-center gap-2 rounded-2xl bg-white/4 p-2 pl-4 text-left">
      <b className="text-sm">Up next</b>
      <span className="min-w-0 flex-1 truncate text-xs text-base-content/65">{left ? `${left} ${left === 1 ? 'track' : 'tracks'}` : 'Nothing after this track'}</span>
      <span className="flex shrink-0 items-center gap-0.5 pr-2 text-xs text-primary">Open<Ic name="right" size={12} width={2} /></span>
    </button>
  )
}

/** The Queue on a phone: its size, a tap to open it, and Save as playlist. */
function QueueLine({ node, tracks, onOpen, onSave }: { node: PlaylistNode; tracks: MusicTrack[]; onOpen: () => void; onSave: () => void }) {
  const secs = tracks.reduce((a, t) => a + t.duration, 0)
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-white/4 p-2 pl-4">
      <button onClick={onOpen} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
        <b className="text-sm">{node.name}</b>
        <span className="truncate text-xs text-base-content/65">{tracks.length ? `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'} · ${totalTime(secs)}` : 'Empty · tap + on a track'}</span>
      </button>
      {node.draft && <button disabled={!tracks.length} onClick={onSave} className="btn btn-sm h-11 shrink-0 rounded-xl">Save as playlist</button>}
    </div>
  )
}

/** The leaves of the tree as tape groups: with 2+ levels the parent is the large head. */
function tapeGroupsOf(tree: GroupNode[], g: Grouping): TapeGroup[] {
  const out: TapeGroup[] = []
  const walk = (nodes: GroupNode[], trail: string[]) => nodes.forEach(n => {
    if (n.files?.length) out.push({ key: n.key, head: trail[0] ?? n.name, name: trail.length ? [...trail.slice(1), n.name].join(' / ') : 'Top level', tracks: n.files })
    if (n.kids) walk(n.kids, [...trail, n.name])
    else if (!n.files) out.push({ key: n.key, head: g.dims.length > 1 ? trail[trail.length - 1] ?? '' : '', name: n.name, tracks: n.all })
  })
  walk(tree, [])
  return out
}

/** Space kept between the columns and the player bar. */
const GAP_ABOVE_BAR = 12

/**
 * The three columns fill the screen down to just above the player bar, whatever the header and
 * the bar measure; the page's own bottom padding (kept for the bar) is cancelled so it does not scroll.
 */
function useFillHeight(on: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<React.CSSProperties>({ height: 'calc(100dvh - 12rem)' })
  useLayoutEffect(() => {
    const el = ref.current
    if (!on || !el) return
    const fit = () => {
      const root = getComputedStyle(document.documentElement)
      const rem = parseFloat(root.fontSize) || 16
      const bar = (parseFloat(root.getPropertyValue('--music-bar')) || 0) * rem
      const top = el.getBoundingClientRect().top + window.scrollY
      const pad = parseFloat(getComputedStyle(el.closest('main') ?? document.body).paddingBottom) || 0
      setStyle({ height: Math.max(420, window.innerHeight - top - bar - GAP_ABOVE_BAR), marginBottom: Math.min(0, bar + GAP_ABOVE_BAR - pad) })
    }
    fit()
    window.addEventListener('resize', fit)
    const watch = new MutationObserver(fit) // the player bar sets --music-bar on <html> when it shows or hides
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    return () => { window.removeEventListener('resize', fit); watch.disconnect() }
  }, [on])
  return [ref, style] as const
}
