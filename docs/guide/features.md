# What it does

Every streaming site carries a different slice of a title: one has the VF, one
has the VOSTFR that came out yesterday, one is simply up today. sestudio treats
them as one catalogue — it asks all of them, shows you what each has, and
switches between them for you when the version you want lives somewhere else.

## Search across sites

One query hits every enabled site, and listings of the same title from different
sites merge into one card. Sites can be turned off individually, and one can be
preferred so its listing wins a merge.

Seasons fold into a single result carrying the season count — a long-running
series takes one card, not twelve. The switch sits in the search toolbar and in
Settings.

## Every version, from every source

VF / VOSTFR / VO availability is collected from **all** the sites carrying a
title, not just the one you happen to be on — so a VOSTFR only one site has is
visible without going looking for it.

* The playlist marks each episode with the versions that exist, struck through
  where none does, and **lists episodes your language lacks** instead of hiding
  them.
* The sources panel shows every site as a row, with its versions and its hosts.
* Clicking a version plays it, moving to the site that has it if needed.
* When the open episode has nothing in the chosen language and another site does,
  it switches by itself — **language first**.

## Watching

Streams play through the server, so host referer/TLS quirks are handled for you.
Each episode is probed across every host it has, and a failing one falls back to
the next.

* The playlist shows the show's other **seasons as a tree**, loading only the one
  you open.
* **Watch state lives on the server** — position, watched flags, next-up — so it
  follows you between devices.
* Hosts carrying soft subtitles (vidzy, premium) hand them to the player as
  sidecar tracks. HLS alternate renditions (`#EXT-X-MEDIA`) are relayed
  untouched, so a multi-track stream exposes its menus by itself.

## YouTube and Twitch

No account, no API key: [yt-dlp](https://github.com/yt-dlp/yt-dlp) does the
work, and videos play, cast and download like any episode.

* **Paste a link** into search to play, download or follow it. The search bar's
  **Videos** kind searches YouTube; Twitch channels are found by name.
* **Follow a channel like a show**: its new videos land in Activity and *New for
  you*, and can download themselves as they arrive.
* **Live Twitch channels** you follow show on Home; a live stream can be
  recorded from its channel page.
* **Import** YouTube subscriptions from a Google Takeout export, and Twitch
  channels by name.
* The **Creators** page, under Discover, lists who is live, who you follow and
  their latest videos.

YouTube needs Node.js or Deno on the server (see [Requirements](running.md#requirements));
Settings warns when neither is there.

## Watchers and notifications

See [Watchers and notifications](watchers.md).

## Downloading

To the server's disk, or straight to the device you are browsing from.

**The order to try is yours.** Rank sites and hosts by clicking them, in the
download window or in Settings: ranked entries are tried first, unranked ones
stay as fallback — an order changes what is *used*, never what is *possible*.
The shipped order is:

```
premium › uqload › vidzy › netu › voe
```

Files land in a per-language folder:

```
<output_root>/<Series Name>/Season 01/VOSTFR/S01E01 - Title.mp4
<output_root>/sestudio_films/VF/<Film Title>.mp4
```

The "already downloaded" check is per language, so the same episode in VF and in
VOSTFR are tracked separately.

## Your downloads, as a source

What is on disk is scanned into its own library and offered **beside** the
streaming sites — it plays straight from the file, with no host to resolve. A
file you placed by hand outside a language folder is listed under `other` rather
than being ignored.

## Casting

DLNA to any renderer on the network, plus Chromecast and AirPlay over HTTPS. The
player hands off both ways: cast from the position you are at, or pull a cast
back into the browser where the TV left off. See
[Casting setup](casting.md).

## Sources and hosts

**Sites** — where titles are found:

| Site | Id | Notes |
| --- | --- | --- |
| FStream | `fstream` | Films and series, French audio |
| French-Manga | `french-manga` | Anime, French dubs and subtitles |
| KissKH | `kisskh` | Asian dramas, films and anime (VOSTFR); its own Home rows |
| UniqueStream | `uniquestream` | Anime, plays directly |
| BFlix | `bflix` | Films and series, original audio with French subtitles |
| YouTube | `youtube` | Videos and channels, through yt-dlp |
| Twitch | `twitch` | Channels, live streams and past broadcasts, through yt-dlp |

**Hosts** — where a stream is actually resolved from:

| Host | Resolved by |
| --- | --- |
| `uqload`, `vidzy`, `premium`, `netu`, `luluvid`, `filmoon`, `voe` | The shared provider registry |
| `kisskh` | The KissKH site itself (its own files) |
