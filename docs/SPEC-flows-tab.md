# Spec: the Flows tab, and flows from a source

> Agreed through mockups, 2026-11-08. The approved boards are
> [`.impeccable/mocks/flows-tab/board.html`](../.impeccable/mocks/flows-tab/board.html) (direction
> **A · Shelf**; B and C on the same board were not picked) and
> [`.impeccable/mocks/flows-tab/from.html`](../.impeccable/mocks/flows-tab/from.html) (sources).
> Open them in a browser at least 1400px wide. They are the visual reference.
> Where this text and a board disagree, this text wins.
>
> Status: built (2026-11-08, #528 to #535). Checked against the code 2026-12-31: the energy words, the doors and
> the lean bonus changed since, and the build plan (§3, §5 to §7) is removed. Section numbers are
> kept because the code cites them.

## 1. Why

- **Clunky.** The tab is two unrelated blocks: a slider panel ("How should it feel now") and a
  grid of same-size cards. On a phone the sliders take the whole first screen.
- **Hard to understand.** A card is a name, an unlabelled line and chips like "1 h · matches
  only", "2 futures", "preset". Nothing says what a flow does or what it will play.
- **No way to aim a flow.** Every flow draws from the whole library. You cannot play a flow over
  one album, one artist, one library or one genre.

## 2. What was decided

| Topic | Decision |
|---|---|
| Layout | **A · Shelf**: one column (max 860px) on desktop and phone. From top to bottom: the playing flow (only while one plays), **From**, **Right now**, **Your flows**, **Starters**. |
| A flow row | Shape (the energy curve, harmony events as dots), name, **one plain sentence** of what it does, the artists it would open with, length, Play, ⋯. Mine also show "made today / yesterday / 3 Nov". |
| Plain sentence | Built from the layers: the moves (SPEC-blend S1: no energy words), harmony events ("up a fifth halfway"), a genre layer ("Progressive House only"), a tempo change ("slows to 145"). |
| Open in place | Clicking a row (not its Play) opens it in place: **Starts with** the first 6 tracks (4 on a phone) from a real render, each with its join tag (In key, Relative, Up a fifth, Break…), then **Another take** (new seed) and **Edit flow** (Copy and edit on a starter). One row open at a time. |
| Playing | While the queue plays a flow: a row on top, outlined in primary, with the shape and a now line (the past dimmed), the current track, "next: X, then up a fifth", Open player. |
| Right now | One slider, the energy the first track starts at ("start at … then holds", SPEC-blend R1), a tempo stepper (− 172 bpm +), Play. Endless. Mood is not shown until tracks have a mood reading. |
| Starters | The presets. Desktop: one row of chips (mini shape + name) under Your flows; click previews it the way a row opens. Phone: rows like Your flows. ⋯ › Copy makes one yours. The `preset` chip goes. |
| Manage | ⋯ on a row: Rename, Copy, Delete (mine); Copy (starters). |
| Sources | A flow plays **from** one or more sources: a **library, artist, album or genre**. Each source has its own rule: **Only** (nothing from outside it) or **Lean on it** (picked first when it fits the shape; others fill in). Only = solid edge, Lean on it = dashed edge, everywhere. |
| Combining | Sources of the same kind add up (two albums = either). Different kinds narrow each other among the Only ones (library Deadmau5 + album X = X's tracks in that library). Lean on it never removes a track; it ranks (`LEAN`, .12 on a slot's Blend score, about a genre match's share). |
| Running out | When Only sources hold less music than the length: **Stop** (the shape is squeezed to what there is) or **Carry on with similar** (the rest is drawn from the whole library, closest first). Default: Stop for an album, Carry on for the rest. |
| From bar | On the Flows tab, above Right now: chips + "Add a source", then one sentence read back: "Only the Deadmau5 library, mostly Progressive House when it fits the shape · 272 tracks, 75 of them Progressive House · enough for 22 h". The sources apply to Right now, every flow and every starter, so every "Starts with" changes. Tap a chip's rule to flip it; × removes it. Kept for the session (localStorage). |
| Add a source | Desktop popover / phone sheet: tabs Genre · Library · Artist · Album, a search field, the list with track counts, **How strictly** (Only · Lean on it, with one line explaining both), Add. Defaults: genre → Lean on it; library, artist, album → Only. |
| Play as a flow | A button on every album, artist, library and genre group of the Music explorer (`ExplorerTree.tsx`). Opens a popover (phone: sheet): the five starter shapes + yours, From prefilled with this group (Only; a genre is Lean on it), **Then** (Stop · Carry on with similar), the first tracks in the chosen shape, **Play as Peak**, and **Open in Flows** (takes the sources to the From bar). |
| Out of scope | The lanes editor (FlowLanes), mood, forks in the From bar, saving sources into a flow (a flow stays a shape; sources belong to the play). |

## 4. Traps (read before touching anything)

- **Pool entries keep `artist`, `album` and `title`** (`_pool()` in `web/routes/music_flows.py`), or
  sources can't filter: the analysis alone has none of them.
- **Every route that renders must take the sources:** render, draft render, play and
  **`/queue/reroute`**. The queue's `source` must store them, or a fork, a reroll or Another take
  drops back to the whole library mid-mix.
- **The "repeat" is one song in two files.** Renders show "Supersonic (My Existence)" and
  "idee4.6.1 / Idee4.6.1" back to back: two files, two ids, same song. `render()` skips
  used **songs**, not only used ids (title + artist, case-folded, the same rule as `songKey` in
  `frontend/src/components/music/edit/focus.ts`).
- **"Starts with" costs a render.** Render a row's preview when it opens, not for every row on
  load; cache by (flow, sources, seed) for the session. The artist line on closed rows comes
  from the same cache once rendered, else from the flow's genre layer, else nothing.
- **Endless flows** render two hours (`render_flow`); the "enough for" sentence compares the
  Only sources' total duration with the length (or two hours for Endless).
- **The dial's own flow** (`DIAL_NAME = 'Now'`) stays hidden from the list, as today. Right now
  keeps saving through it.
- **Duplicate names** ("New flow" twice) are real data. Rows tell them apart by date; do not
  rename anything.
