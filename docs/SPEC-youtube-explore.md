# Spec delta: YouTube explore

Status: implemented (2026-12-31). Changes `docs/SPEC-youtube-browsing.md` §3.1
to §3.3. Approved on mockups; built on autopilot.

## 1. Objective

Watching YouTube in sestudio should lead somewhere new without an account:
to other channels, to a channel's older videos, and to subjects the user picks.

**Discover, a channel and a video are the same page at three zoom levels.**
They share the channel strip, the groups of videos, the ⋯ menu and Follow. A
video has them as one list beside the player instead of rows (§2.4).

Today: Discover is one shelf of newest videos per followed channel, a channel
is one list newest first, and Up next offers the newest unrelated video of the
followed channels.

## 2. New behaviour

### 2.1 Shared pieces

- **Row**: a heading, an optional reason, "See all". Four cards on desktop; on
  phones it slides sideways (ten cards). A row with nothing is not drawn.
- **See all** opens the group in place, with a way back. On Discover and on a
  channel it is in the URL, so the browser's Back works.
- **Card**: thumbnail, title on two lines, then the channel's face, name and
  age. In rows of channels not followed, Follow takes the age's place.
- **⋯ menu** on every size: Play, Play next, Cast, Download, Not for me.
  - *Play next* puts the video next, marked "Next, added by you".
  - *Not for me* hides that video only, everywhere, with Undo. It isn't offered
    where nothing is hidden: search results and a channel's full list.
- **Channel strip** (Discover and channel): "All", then the followed channels'
  faces with a count of new unwatched videos. A live channel comes first with a
  LIVE badge. The others are by newest upload.
- **One search** ("Search videos and channels") and **Manage follows** on both.

### 2.2 Discover (`#/creators`)

| # | Row | From |
|---|---|---|
| 1 | New since \<day\> | followed channels, not watched |
| 2 | Channels like yours: "Several of your channels lead here" | channels that YouTube relates to at least two followed ones |
| 3 | Because you watched \<title\> | YouTube's related list of the last video watched |
| 4 | Your topics | tiles, name below the picture, ending on "Add a topic" |
| 5 | Classics you missed | most viewed videos of followed channels, not watched |

- A video appears once on the page, in the first row that has it.
- The All / YouTube / Twitch tabs are gone.
- "See all" on New lists the watched ones too and holds "Mark all as seen" and
  the line about subscriber-only VODs.
- A visit lasts until the page has been closed for four hours, so opening a
  channel or a video and coming back keeps "New" as it was.
- With nothing new, the first row is "Latest videos" instead.
- Without any follows, the page stays the way to start following.
- The Discover menu has one "YouTube & Twitch" link, as there is one page.

### 2.3 Channel (`#/channel?u=…`)

- Header as today, live block as today, then the rows: **Newest**, **Their
  classics**, **By game**, **Playlists**, **Channels like this**.
- "See all" on Newest is today's page: tabs, cadence and the channel's search.
- Twitch only has its lists, so it goes straight to them.
- **By game**: names in brackets at the end of titles, "(Subnautica)", in the
  last 200 uploads. Only names on two videos or more; part numbers and words
  like "compilation" are not names. "Minecraft Hardcore" joins "Minecraft".
- **Playlists**: the channel's, in its order, without those that hold half the
  channel or more (over 100 videos). Inside one: its own order, and Up next
  follows it.

### 2.4 Video (YouTube and Twitch on the watch page)

Everything a video leads to is in **one bar**: beside the player on desktop, as
tall as the window and scrolling by itself, with nothing left under the video;
under the player on phones, where the page scrolls. The player is as wide as
lets its title and buttons fit in the window with it; the bar has the rest.

- **Up next** at the top, folded to the next video; ▾ shows every episode.
  Within a series it has the name, "1 of 4", Autoplay, and the episodes with
  Playing and Next. The first that applies:
  1. the playlist the video was opened from;
  2. a numbered series ("[6/10]", "#6", "Partie 6");
  3. the videos of the channel whose title ends with the same "(Game)", in the
     order they came out.

  Without one, Up next is the newest unwatched video, as before.
- **Chips**: *All*, *Only \<channel\>* (on or off), then the groups:
  - everyone: Channels like this, \<Game\> by others, Their classics. A video
    without a game has "Related to this video" in the second one's place;
  - only the channel: Newest, Their classics, then its ten biggest games.
- **One list.** On *All* it takes the first video of each group, then the second
  of each, up to ten (three games at most), and each has a tinted label saying
  why it is there: Like this, the game, Classic, New. A chip shows its whole
  group, without labels. A group that loads keeps its places, so nothing moves.
- **A row**: thumbnail, title on two lines, label, channel, Follow for channels
  not followed (else the age), and the ⋯ menu.
- **Colours**: violet like this, pink games, lime classics, teal new; a chip has
  the colour of its labels.
- *Only* starts off. It stays when another video of the same channel opens and
  resets for another channel. While on, autoplay never leaves the channel.
- Twitch has no suggestions: its newest videos under their name, without chips.

### 2.5 Topics

- A topic is a name ("GTA 6"). Opened, it has the switch *Everyone* (YouTube's
  search, with the user's channels first) / *My channels* (searched in each
  followed YouTube channel).
- "Add a topic" takes a name and suggests some from what was watched: game
  names at the end of titles, and tags found on videos of two channels or more.
  Tags are kept when a video is played, which costs no request.
- Topics and hidden videos are kept on the server, so the phone and the desktop
  share them.

### 2.6 Speed and YouTube's limits

- Each row loads by itself; a slow or failed one never holds the others.
- Suggestions are kept 12 h, uploads by game and playlists 6 h. Past that the
  old list shows at once while a new one is made in the background.
- "Channels like yours" reads at most 12 followed channels, two requests at a
  time. YouTube's rate limit stops every row's requests, as it does today.

## 3. Assumptions

1. "Channels like …" leave out channels already followed.
2. "Play next" holds several videos, the last added first, until they are
   played or the app is reloaded.
3. Game and topic searches ask YouTube in French, as the related lists already
   ask for France: it keeps French titles and finds French channels.
4. The Home "For you" widget stays as it is.
5. Hover still shows Play, Cast and Download over the picture on desktop.

## 4. Success criteria

- On a video titled "… (Subnautica)", Up next lists the channel's Subnautica
  videos in order and autoplay goes to the next one.
- Discover shows no video twice, and hiding one removes it from every row.
- Opening a channel from the strip and coming back keeps the same "New".
- A row whose request fails disappears; the page never shows an error for it.
- No page scrolls sideways at 390 px, and every action works by keyboard.
- Unchanged: follows and auto-download, live and Record, Past streams and
  Highlights, cadence, the channel's search, Twitch's Up next.

## 5. Not included

- Evening mix (later, as "Play all"), signing in to YouTube.
- Original titles everywhere: YouTube's lists give some titles translated to
  English. Newest, classics and "Channels like …" show the originals.
- Mood searches ("humour"): YouTube answers them badly.
