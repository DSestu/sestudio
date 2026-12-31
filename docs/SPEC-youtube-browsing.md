# Spec: browsing YouTube and Twitch

> Agreed 2026-12-09: 11 user stories, then mockups (desktop and phone) for five screens.
> Channels stay separate and duplicate videos are not merged (the user declined grouping).

## 1. Why

The YouTube & Twitch page opened on follow management: the add box and eight rows of
auto-download switches came first, and the first video started about 750px down on a phone.
Below them sat one flat grid of 60 videos (about 6,100px on a phone) mixing watched and new,
including subscriber-only Twitch VODs that can't play. The watch page offered only "More from
<channel>". Searching a followed creator's name in Everything found nothing from YouTube or
Twitch. Nothing recommended anything.

## 2. User stories

**Catch up**
1. Opening YouTube & Twitch shows what's new since my last visit, unwatched first, before any management.
2. Watched videos and subscriber-only VODs I can't play don't crowd the new list.
3. Every card plays, casts or downloads without opening its page first.

**Pick something**
4. I browse by channel: one shelf per followed channel with its newest videos.
5. Who is live stays on top whenever someone is.

**Recommendations**
6. In the player, Up next continues a numbered series ([6/10] → [7/10]), then YouTube's related videos.
7. Outside the player, a For you row (Creators page and Home) holds videos related to what I watched lately, from channels I don't follow yet, each with Follow.

**Manage**
8. Following, auto-download, unfollow and import live in one Manage panel (a bottom sheet on phones).

**Search**
9. Everything also shows matching channels (followed first) and a row of videos.
10. The Creators page has one search box that finds videos and channels; I can follow from it.
11. The channel page has a search box over that channel's videos.

## 3. Screens

> §3.1, §3.3 and the channel page of §3.5 were replaced by
> `docs/SPEC-youtube-explore.md` on 2026-12-31.

### 3.1 YouTube & Twitch page (`#/creators`)

Top card: title, `<n> new since <day> · <n> followed`, the All / YouTube / Twitch tabs, and a
**Manage follows** button (phone: an icon button beside the bell). Then, in order:

1. **Search videos and channels**: a page search box. Typing shows two groups as you pause:
   Channels (Twitch and YouTube, followed ones first, Follow on the rest) and Videos (YouTube's search).
2. **Live now** (only while someone is): unchanged LiveNow strip, hidden on the YouTube tab.
3. **New since <day>**: the followed channels' videos published after the last visit, with chips
   **Unwatched** (default) / **All** and **Mark all as seen**. 8 cards (phone: 5 rows), then
   **Show N more**. Subscriber-only Twitch VODs are left out, with one line saying how many.
   With nothing new, the section says so and shows the latest 8 instead.
4. **For you**: a horizontal row (see §4.2), with a **Follow** on each card. Hidden when empty.
5. **Your channels**: one shelf per followed channel, newest upload first: avatar, name, site icon,
   `<n> new`, **See channel ›**, and its 5 newest videos in a row (phone: a scrolling strip).

Cards (VideoGrid): NEW badge on new ones, progress bar, watched dimmed. On hover (desktop) or the
⋯ button (phone), **Play · Cast · Download** act on the video directly. Cast opens the existing
device picker; Download queues it like the watch page's Download.

The **last visit** is stored in the browser (`localStorage`), moved forward when the page is left
or **Mark all as seen** is pressed, so "new" is stable while the page is open.

### 3.2 Manage follows

A side panel on desktop (460px, over a scrim) and a bottom sheet on phones, opened from the top
card. It holds the existing pieces: the channel add box (FollowSearch), the Following rows
(avatar, name, site, Auto-download switch, unfollow ×), and Import (Takeout CSV, Twitch names).
With no follows yet, the page shows the add box and Import inline, as today.

### 3.3 Watch page, YouTube and Twitch videos

Right column (desktop) / below the player (phone):

- **Up next** card: the next part of a numbered series from the same channel, found by the
  title's `[n/m]`, `#n`, `Partie n`, `Part n`, `Ep n` with the rest of the title equal.
  Without a series: the next unwatched video in New. With an **Autoplay** switch (stored).
- Tabs **Related** (YouTube's own related list; channels I follow tagged **Following**) and
  **More from <channel>**: 12 videos, in turn one of the 4 newest, one of the channel's most
  viewed and one older upload, drawn again for each video opened. Without a popular list
  (Twitch, or YouTube's feed failing) it is the newest ones. Twitch videos have no related list: the tab is hidden.
- Phone: tabs **Up next · Related · Channel**. Up next lists the card, then the series' earlier parts. They slide and drag like the page's own tabs; on desktop a click slides, a mouse does not drag.
- At the end of the video, the player's countdown (5 s) shows as a corner card with the next
  video's thumbnail, **Play now** and **Cancel**; it plays the Up next video.

### 3.4 Search, Everything

When the query is two characters or more, Everything adds, above films and series:
- **Channels**: followed channels whose name contains the query (instant, no request), then Twitch
  and YouTube channel search hits not already followed, with Follow. Up to 6 (phone: 2 + "N more ›").
- **Videos**: a row of YouTube's video search results, **See all on YouTube & Twitch ›** opens the Videos kind.
Both are asked only after the title search has answered, so the title results are never slower.

### 3.5 Home and channel page

- Home gets a **For you · from YouTube** widget (3 cards, **See all ›** to the Creators page).
- The channel page gets a search box that filters its loaded videos by title (all tabs loaded so far).

## 4. Backend

### 4.1 Related videos

`GET /api/videos/related?url=<youtube watch url>` → `VideoInfo[]` (up to 20), from YouTube's public
`youtubei/v1/next` endpoint (WEB client, no account; verified 2026-12-09: 21 related videos with
thumbnail, duration, channel, channel id). Cached 6 h per video. Counts toward the YouTube
cooldown: a 429 starts the same 15-minute pause as yt-dlp. Twitch URLs return `[]`.

### 4.2 For you

`GET /api/creators/for-you?u=<url>&u=<url>…` (the browser sends its last 5 watched YouTube videos,
most recent first) → related videos of each, interleaved, deduplicated, dropping videos from
followed channels and the given videos themselves; up to 20. Cached 1 h per input set.

### 4.3 Subscriber-only VODs

Twitch doesn't tell an anonymous client which VODs are subscriber-only (checked: `resourceRestriction`
is null and every VOD's token lists restricted bitrates). So a VOD is marked once a play fails
with "Subscribers only": the site remembers it (persisted in the settings dir), and
`/api/creators/latest` sets `restricted: true` on it.

## 5. Plan (one PR each, in order)

| # | PR | Size |
|---|---|---|
| 1 | Backend: related videos, For you, subscriber-only marks; this spec | M |
| 2 | Creators page: new since last visit, card actions, For you, channel shelves, Manage panel, page search | L |
| 3 | Watch page: Up next (series), Related tab, corner countdown card | M |
| 4 | Search: Channels and Videos rows in Everything | S |
| 5 | Home For you widget; channel page search | S |

## 6. Risks

- `youtubei/v1/next` is undocumented; when its shape changes, Related and For you go empty
  (never an error page). The parser is tested on a saved response.
- Five related lookups per Creators visit: cached, and paused with the rest of YouTube on a 429.
