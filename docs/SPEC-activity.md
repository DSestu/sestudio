# Spec: Activity page — V1

Status: approved 2026-12-31 (list and grid mockups), built on autopilot. Plan and tasks at the end.

## Objective

Activity (`#/notifications`) answers "what is new, and what do I start?". A critique on the live data
(19/40) found one stream shown as two rows, no way to see one channel, a watcher column 2,600 px tall,
failures that say nothing, and phone titles cut at 139 px. Stories, by frequency:

1. See what is new tonight and start one thing.
2. Find a missed stream once, and know whether it is live, recorded or gone.
3. See one channel only.
4. Clear a channel, with an undo.
5. Notice a broken watcher and fix it.

## 1. Items

An **item** is the unit of the feed and of every count (page, chips, watchers, nav badge).

- A **stream** is one item: its live notice and its recording, for every followed Twitch channel that
  streamed it. Events join when the title is the same (case and spaces ignored) and they arrive within
  36 h of the first. An item holds at most one live notice and one recording per channel, so the same
  title used again the next day is a new item.
- Anything else is one item per event. The page still shows a series' new episodes of one day as one row.
- An item is unread while any of its events is. Reading it reads all of them.
- Items are sorted by their newest event; a stream moves up when its recording lands.

What a stream says:

| Case | Text | Plays |
|---|---|---|
| on air (`/api/live`, same channel and start) | Live now · since 14:00 | the live stream |
| has a recording | Streamed · time | the recording |
| no recording, under 36 h old, not on air | Stream ended, no recording yet | nothing |
| no recording, older | Stream ended, no recording | nothing |
| the live check has not answered, or the channel is no longer followed, under 36 h old | Went live · time | the channel |

"Yet" is there because a recording is only reported once the stream is over and the next check has run.

A stream several channels shared shows one pill per channel (avatar and name) that plays that channel's
own copy. A single channel's name opens its page.

The whole row or card is the title's press area: it plays, or opens the channel when there is no recording.

## 2. API

- `GET /api/notifications/feed?show=&unread_only=&before=&limit=` → `{items: [{id, key, events}], counts, more}`.
  `show` is `all`, `titles` (series and films, searches included), `channels` or a watcher id.
  `before` is the `id` (newest event) of the last item held; unlike an offset it survives marking read.
- `counts` = unread items: `{all, titles, channels, watchers: {"<id>": n}}`, over the whole timeline.
- `POST /api/notifications/read` also takes `{show}`. Read and unread answer with `counts`.
- `unread` everywhere, the nav badge included, is `counts.all`.

## 3. Page

- **Filter bar**, sticky. Desktop: All · Series & films · Channels · [chosen watcher ×] · Unread only ·
  List/Grid · Mark all read. Phone: a scrolling strip (All, Series & films, each channel with its count,
  Unread only), then a line with "N new", the switch and the mark-read button. With a filter on, the
  button is "Mark N read" and clears only that.
- **List**: days, each with "Mark read". 16:9 picture (112 px), title, who, what, time. Desktop: Watch
  button and check. Phone: tapping the row plays, titles take up to 3 lines, the check sits in the meta line.
- **Grid**: 3 columns on desktop, 2 on the phone, grouped by week. The check is in the picture's
  top-right corner, a LIVE label top-left, Play on hover. A poster stands on a blurred copy of itself.
- List is the default; the choice is saved with the other layouts, so it follows the user.
- **Watchers**: a column that scrolls by itself on desktop, folded above the feed on the phone. Failing
  ones first, as a card with the cause in plain words, Try again, Details, Remove. The others are one line
  each: picture, name, last check, unread count; the line filters the feed, the arrow opens the settings.
  "Watch for new releases…" stays at the column's foot.

## 4. Failures and undo

- Mark read and Remove show a toast with **Undo** for 6 s. A removal is sent when the toast ends or the
  page is left, so an undo keeps the watcher's baseline.
- A failed write puts things back and shows a toast with **Retry**. A failed watcher change says so inside
  that watcher, with Retry.
- A feed that cannot load says so, with Try again; what is already on screen stays.

## Commands

Build `scripts/heavy.sh npm --prefix frontend run build` · lint `scripts/heavy.sh npm --prefix frontend run lint`
· `uv run ruff check src tests`. Tests run on the pull request.

## Testing

- `tests/test_watcher_feed.py`: joining, splitting, counts, filters, paging after a mark-read.
- `frontend/src/activityGroups.test.ts`: rows per day, weeks, the stream table above.

## Boundaries

- Always: copy of the live data for previews; keep Home, the nav badge and the Creators links working.
- Ask first: restarting the live server.
- Never: a schema change (joining is computed when read); writes to the live server in tests.

## Success criteria

- One row per stream across pages, and every count matches what its filter shows.
- One click to one channel; "Mark N read" leaves other channels alone; Undo restores exactly.
- The watchers column fits a 900 px window. Phone titles are at least 200 px wide with no sideways scroll.
- Stopping the server and marking an item read shows a Retry, and the item is unread again.

## Out of scope (deferred)

- Live updates while the page is open, YouTube lives, keyboard shortcuts for the feed.
- Joining a stream whose title changed midway: the two titles stay two items.

## Plan

1. `watchers/feed.py` (joining, counts), routes, tests.
2. Client store `activity.ts`, row logic `activityGroups.ts`, tests.
3. Filter bar, list, grid, toast. 4. Watchers panel. 5. Browser check at 390 and 1440 px, build.
