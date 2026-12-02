// What each word on the Music page means, in plain words. Shown by <Term k="..."> on hover, focus or long-press.

export const TERMS = {
  blend: { title: 'Blend', text: 'The playlist orders itself so each track flows into the next, around the tracks you pinned. Drop a track in and it finds a good place.' },
  handOrder: { title: 'Hand order', text: 'The tracks stay exactly where you put them. Nothing moves on its own.' },
  bestBlend: { title: 'Best blend', text: 'Reorders this list so neighbouring tracks sound good together, aiming at the shape you pick. Your files are not changed.' },
  shape: { title: 'Shape', text: 'How the energy should travel through the list: stay level (Hold), build up (Lift), wind down (Ease), or rise and fall (Arc).' },
  fits: { title: 'Fits next', text: 'Tracks from your library that sound good after the one playing, or after the last track of the queue. Best matches come first.' },
  orbit: { title: 'Orbit', text: 'Every track around the one you picked, nearer meaning a better match. Rings: Fits next (the best), Close, A step away, Far.' },
  joinScore: { title: 'Join score', text: 'How well this track flows into the next, from 0 to 100. Higher is smoother; tempo, key, energy and genre all count.' },
  clash: { title: 'Clash', text: 'The two keys sound sour together when mixed. A short fade or a different neighbour usually fixes it.' },
  hold: { title: 'Hold', text: 'Energy stays about the same across this join.' },
  lift: { title: 'Lift', text: 'Energy goes up across this join: the next track feels bigger.' },
  ease: { title: 'Ease', text: 'Energy comes down across this join: the next track is calmer.' },
  roughJoins: { title: 'Rough joins', text: 'Places where one track follows another badly: a key clash, a big tempo jump or a sudden energy change. Use Fix to repair one.' },
  fillFromFlow: { title: 'Fill from a flow', text: 'Adds tracks that follow a flow you made in the Flows tab, for as many minutes as you choose.' },
  lean: { title: 'Lean on it', text: 'Tracks from this source are picked first when they fit the shape; other tracks fill in where it has none.' },
  only: { title: 'Only', text: 'Nothing from outside this source is used.' },
  unread: { title: 'Unread', text: 'Not analysed yet, so its mood, tempo and key are unknown. Analysis runs on its own in the background.' },
} as const

export type TermKey = keyof typeof TERMS
