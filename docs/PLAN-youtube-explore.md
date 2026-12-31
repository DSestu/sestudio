# Plan: YouTube explore (docs/SPEC-youtube-explore.md)

Checks here: ruff, eslint, tsc and build. The tests run on GitHub.

1. **Server.** `sites/explore.py`: game names and grouping, the channel's
   playlists and search, similar channels, original titles, tags kept at play
   time. `web/routes/explore.py`: `/channel/games`, `/channel/playlists`,
   `/channel/similar`, `/playlist`, `/creators/similar`, `/creators/classics`,
   `/topics/videos`, `/topics/ideas`. `StaleCache` beside `TtlCache`. Two
   preference keys. Verify: tests, and each route on real channels.
2. **Shared card and row.** `VideoGrid` gains the ⋯ menu on every size and the
   face line; `ExploreRow`, `Tiles`, `ExploreGroup`; stores for hidden videos,
   topics, Play next and the open playlist. Verify: unit tests of the stores.
3. **Video page.** `UpNext` and `ExploreHere` replace `VideoSide`. Verify: a
   "(Game)" video, a playlist video, a Twitch VOD, at 1440 and 390 px.
4. **Channel page and Discover.** `CreatorsShell` (header, search, strip), the
   rows, the URL of an open group, the visit rule. Verify: the same.
5. **Topics.** The row, the dialog, the opened topic.
6. **Finish.** The three weakest points, a review of the diff, the old spec
   updated, code no longer used removed.
