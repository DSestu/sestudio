# Spec: open any link — V1

> Status: shipped 2026-12-25. Decided: local network links open when
> pasted, never from a public page (first refused, changed 2026-12-25),
> catalogue links later, WARP as the last retry, several videos on a page open as a series,
> playlists keep the site's own order.

## 1. Objective

Paste any video link in the search bar and play it like any other source: in the browser, on a
TV or Chromecast, with the quality and AI frames controls, or as a download.

Today only YouTube and Twitch links open (`frontend/src/videoLinks.ts`, `routes/creators.py`).
Any other URL is searched for as a title and finds nothing.

**Stories**
1. I paste a link to a page holding a video and get its card: picture, title, length, Play, Download.
2. I paste a direct `.mp4`, `.m3u8` or `.mpd` address and it plays.
3. A site that turns away non-browsers still opens, without my setting anything.
4. When a link can't play, the card says why.
5. A link I started shows in Continue watching and resumes where I left it.
6. A page holding several videos opens as a series, one episode per video, longest first.

## 2. What yt-dlp returns (measured 2026-12-25, yt-dlp 2026.10.26)

| Link | Plain | As Chrome | Plays through today's path |
|---|---|---|---|
| Dailymotion | 4 HLS formats | 2 | yes |
| archive.org | 3 files, need cookies | same | once cookies are sent |
| TED | HLS + 1 file | same | yes |
| Direct `.m3u8` | 5 HLS formats | same | yes |
| Direct `.mpd` | 11 DASH, picture and sound apart | same | **no** |
| Wikipedia page | refused (429) | opens | once read as Chrome |
| Vimeo | needs a login | same | no |
| A page with no video | "Unsupported URL" | same | no |

| Commons category page | not tried | 30 videos in 4 s | as a series |
| w3schools video page | not tried | 2 videos, the same file twice | as one video |

So: ask plainly first, as Chrome only when refused; carry cookies; and DASH needs new work.

Videos found in a page come with no length and no size, all under the page's title with a number.
Reading a length with ffmpeg took about 0.6 s per file, 8 at a time.

## 3. Behaviour

### 3.1 Search bar and card
- Any `http(s)://` address is a link. YouTube and Twitch keep their own handling.
- The lookup starts 400 ms after the last keystroke: a half-typed address must not be fetched.
- Placeholder: "Search titles, or paste any video link" (phone: "Search, or paste any video link").
- The existing `LinkCard`, unchanged in layout: a panel under the bar on desktop, a bottom sheet
  on phones. It names the site by its host ("Link · archive.org video"). No Follow button.
- With several videos: "Link · example.org · 5 videos", the page's title, "Longest first · 1 h 56 in
  all", **Play** (opens the series on its first episode) and **Download all 5**.
- Errors, in the card: no video on this page · the site needs a login · the video is copy-protected
  (DRM) · the site refused the server · the link leads to this server
  itself, or from the web to the local network. Anything else shows
  yt-dlp's own reason.

### 3.2 Watch page
- The same page as a YouTube video, without Up next and channel videos.
- Progress is keyed by title. Direct files have titles like `index` or `video`, so a title taken
  from a file name gets its host appended (`index · example.com`) to keep two links apart.
- No language switch: a link has no VF/VOST versions.

### 3.3 Looking like a browser
- Three tries, each only when the site refused the one before (403, 429, 451 or a Cloudflare
  challenge): plainly, with `--impersonate chrome`, then as Chrome through the built-in WARP tunnel
  (`warp.proxy_url()`), which hides the server's address. Where WARP has no build it is skipped.
- What worked is remembered with the result, and used for the stream and the download: many stream
  addresses only answer the address that asked for them.
- The stream proxy sends the headers yt-dlp gives for the chosen format (User-Agent, Referer,
  Origin, cookies) instead of the fixed ones, over Chrome's TLS handshake when that was needed.
- ffmpeg reads through the proxy as it does now, so AI frames, re-encoding and casting get the
  same treatment with no code of their own.

### 3.4 Picture and sound apart (DASH)
- A link offering only separate picture and sound plays with both, and can be sought.
- yt-dlp lists every DASH fragment with its length, so the server writes an HLS playlist from them:
  no ffmpeg, no re-encoding, and seeking works. To be proven first, in the browser and on a TV.
- Two whole files (no fragments) get the same playlist, written from the index such files start
  with: they seek too, which `ffmpeg -c copy` would not. A pair without an index is not joined.

### 3.5 Several videos on a page
- One season, one episode per video, on the page a folder season already uses: episode list, Next,
  Autoplay, Shuffle, pick and download. The header reads "example.org · 5 videos".
- **Order:** a playlist (its videos have pages of their own) keeps the site's order. Videos found
  loose in a page: longest first. Videos whose length can't be read come after, biggest file first, then in
  page order. Each row shows its length, or its size when there is no length.
- Lengths yt-dlp doesn't give are read with ffmpeg through the same headers and route, 8 at a time
  and 10 s in all; what isn't read by then counts as unknown.
- The same file listed twice is one video, and a page left with one video opens as a single video.
- An episode is named by its own title, or its file name when yt-dlp only numbers the page's title.
- At most 50 videos; the card says "50 of 120" beyond that. Videos that can't be opened are left out.
- Progress is kept per video address, as folder seasons do per file, so a new video on the page moves
  episode numbers without moving anyone's progress.

### 3.6 GIFs
- A link to a GIF, or to a page whose video is a GIF, plays as a video, over and over, without sound.
  In a series it plays once, then Next.
- Giphy, Tenor and Imgur serve GIFs as MP4s: those are played. Any other GIF (100 MB at most) is made
  into an MP4 by the server when it is played, so it also seeks, casts and downloads.
- A `.gif` address is one only if its file is: some pages are named that way.
- GIFs lying about in an ordinary page are not listed: most are buttons and thumbnails.

## 4. Design

- `sites/creators.py`: a third `_YtDlpSite`, id `web`, registered last. It owns any http(s) URL no
  other site owns, is not searchable, and has no channels. A single video is a one-episode title, as
  for YouTube; several are a season whose episodes carry their own address and progress key.
- `/api/link` gains the number of videos and their total length; `/api/season` a length, a size and a
  progress key per episode. `/api/stream/resolve` keeps its shape.
- Proxy tokens are signed but readable by the client, so cookies stay out of them: the headers
  and route live in server memory and the token carries their id. After a restart the player
  resolves again.
- `IMPERSONATE_PROVIDERS` stays for vidzy; a `web` stream decides per link.
- A single `web` video uses the watch page's video layout, several its folder layout; `web` joins the default
  provider order, but not the site ranking: no search finds it.

### 4.1 Safety
The server has no login, and its proxy is closed on purpose: it only fetches addresses it signed
itself. Opening any URL would let any page on the web send it to the router's admin page or
other machines at home. So:
- Only `http` and `https`. A link whose own host is on the local network (private or Tailscale
  ranges) opens; loopback and link-local addresses never do.
- From any other link the local network stays closed: every host must resolve to public addresses
  only, and videos a page lists at local addresses are left out.
- A local link never goes through WARP, and its certificate isn't checked.
- Everything a link makes the server fetch goes through one local proxy that resolves the host,
  refuses it if its addresses break the rules above, and connects to the address it checked. That
  covers redirects, playlist entries and segments, for yt-dlp and for the player. Downloads read
  the stream from the server's own proxy, so they are covered too.
- Cookies go only to the host that set them.
- The address check runs before the WARP tunnel too, never left to the far end.

## 5. Commands

```
Backend tests:  uv run pytest tests/sites tests/web
Lint:           uv run ruff check . && uv run ruff format --check .
Frontend tests: cd frontend && npx vitest run
Frontend build: cd frontend && npm run build
Preview:        .claude/skills/live-preview/preview.sh --backend
```

## 6. Testing

- `tests/sites/`: which links `web` owns, the three tries (each only on refusal), error wording,
  title of a bare file; for several videos the order with missing lengths, duplicates, names, the cap. yt-dlp is faked; no test touches the network.
- `tests/web/`: headers and cookies reach the upstream and never the client; private addresses
  refused for the link, a redirect and a playlist entry.
- `videoLinks.test.ts`: what counts as a link; the 400 ms wait.
- By hand: each row of §2, on desktop, on a phone, and cast to a real TV and Chromecast.

## 7. Boundaries

- **Always:** YouTube, Twitch and the catalogue sites behave exactly as before.
- **Ask first:** a new dependency; anything touching the live server.
- **Never:** break DRM; put cookies in a token or a log; fetch a private address.

## 8. Success criteria

1. Every §2 row except Vimeo and the page with no video plays, seeks, and downloads.
2. Those two show the right message.
3. A link that needs no Chrome retry shows its card as fast as yt-dlp alone allows (one run).
4. A video at `http://192.168.1.x` plays; `http://localhost:8080` and a public URL redirecting to
   either are refused.
5. AI frames and a lower quality work on an HLS link and on a direct mp4.
6. The Commons page opens as a series, longest first; the w3schools page as one video.
7. When a page gains a longer video, the progress of the others stays on the right one.
8. A site refusing the first two tries plays through WARP, stream included.

## 9. Out of scope (deferred)

- Signing in to sites (cookies import): needs its own storage and settings.
- Links to catalogue sites (Flemmix, FStream…) opening that title: the card says to search for it.
- Pasting a video host's embed page (voe, uqload, vidzy…).
- Android's Share menu sending a link to sestudio.
