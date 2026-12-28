# Running it

```bash
uvx --python 3.13 sestudio
```

That is the whole install — [uv](https://github.com/astral-sh/uv) brings its own
Python, and ffmpeg ships in the wheel. Plain `uvx sestudio` works too: uv may take a
newer Python there, and sestudio then starts itself again on 3.13, a little slower.

It prints two URLs:

| URL | Use it for |
| --- | --- |
| `http://<host>:8080` | Browsing, watching, downloading, DLNA |
| `https://<host>:8443` | Chromecast and AirPlay (they require HTTPS) |

The server keeps running in the terminal — downloads continue even after you
close the tab. Stop it with Ctrl-C.

> [!WARNING]
> There is no authentication. The default bind (`0.0.0.0`) makes the UI
> reachable from every device on your network, which is what casting needs — run
> it only on a network you trust, or pass `--host 127.0.0.1`.

## Options

```bash
uvx --python 3.13 sestudio                       # no install
uvx --python 3.13 sestudio --https_port 9443     # same, on another port
uv sync && uv run sestudio                       # from a source checkout
```

`sestudio` starts the web UI — it is the only command.

| Flag | Default | Description |
| --- | --- | --- |
| `--host` | `0.0.0.0` | Bind address (`0.0.0.0` = reachable from your LAN) |
| `--http_port` | `8080` | HTTP port (browsing, DLNA, cast media fetch) |
| `--https_port` | `8443` | HTTPS port (Chromecast / AirPlay) |
| `--no_http` | off | Don't start the HTTP server |
| `--no_https` | off | Don't start the HTTPS server |
| `--no_resolve` | off | Skip live-domain auto-resolution |
| `-v`, `--verbose` | off | Debug logging |

What the server prints is also under **Settings → Server log**, wherever it runs.

## Where it keeps things

Everything lives in `~/.config/sestudio/` (inside the app's private storage, on
the Android app):

| File | Contents |
| --- | --- |
| `config.json` | Output folder, language, download destination, site and host ranking, TMDB key, notification channel |
| `library.db` | SQLite: watch state, watchlist and favourites, the downloaded-file manifest, watchers and their timeline |
| `tmdb_cache.json` | Metadata lookups, misses included |
| `cert.pem` | The self-signed HTTPS certificate |

> [!NOTE]
> **Metadata** — posters, ratings, synopses, cast and a "Trending this week" row
> come from [themoviedb.org](https://www.themoviedb.org). Released builds ship a
> default key, so `uvx sestudio` works with no setup. To use your own, set
> `TMDB_API_KEY` in the environment or save it in Settings; either takes
> precedence. Keys are free. The key is never sent to the browser, and builds
> from a source checkout have no default key — enrichment stays off there until
> you supply one.

## Requirements

[uv](https://github.com/astral-sh/uv) — that is the only thing you install.
Everything else is bundled: uv provides Python (3.11 to 3.13), and `yt-dlp` plus
a static `ffmpeg` ship as dependencies. A system `ffmpeg` on `PATH` is preferred
when present, giving a real `ffprobe` and fuller codecs.

**YouTube** also needs [Node.js](https://nodejs.org) or
[Deno](https://deno.com) on the server's `PATH`: yt-dlp runs YouTube's player
code with it. Everything else works without.

The wheel bundles a static ffmpeg, so it targets the platforms
[`imageio-ffmpeg`](https://github.com/imageio/imageio-ffmpeg) ships wheels for:

| OS | Arch |
| --- | --- |
| Linux | x86_64, arm64 |
| macOS | arm64 |
| Windows | x86_64 |

The Android app needs an arm64 phone on Android 8 or newer, and brings the rest.
