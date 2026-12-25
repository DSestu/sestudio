# Plan: open any link

Shipped 2026-12-25 (#790, #795 and the series PR). Spec: [SPEC-open-links.md](SPEC-open-links.md). Three PRs, each usable on its own, in order.

## PR 1: one link, one video
- `guard.py`: a loopback HTTP proxy that connects to public addresses only, straight or through
  WARP. Everything a link makes the server fetch goes through it (yt-dlp, the stream proxy, ffmpeg
  and downloads through that proxy), so redirects are checked, and the address checked is the one
  connected to.
- `http_client.py`: `Upstream`, how one stream is fetched (headers, cookies, Chrome or not, route).
  `web/routes/stream.py` keeps them in memory; the token holds an id (`h`).
- `sites/web.py`: `WebSite`, the three tries, error wording, title of a bare file. It never claims a
  link by itself (`owns_url` is False): old deep links with no source must keep falling to FStream.
- `/api/link` takes any link; a catalogue site's link says to search for the title.
- Frontend: link detection, the 400 ms wait, host names, no language switch.
- Check: tests, then real links from the spec's table in a browser.

## PR 2: picture and sound apart (DASH)
- An HLS master and playlists written from yt-dlp's fragments, kept in memory and served by the
  stream proxy like any master. Two whole files: the same, from the index they start with.
- Check: `.mpd` plays and seeks in Chromium, and through the server's ffmpeg (what a TV gets).

## PR 3: several videos on a page
- `WebSite` lists, dedupes, measures and orders; `/api/season` carries length, size and progress key.
- Frontend: the card's count, the folder layout, lengths in the list, progress by key.
- Check: the Commons page as a series, the w3schools page as one video.
