# /// script
# requires-python = ">=3.12"
# dependencies = ["certifi", "mutagen", "numpy", "pillow", "playwright"]
# ///
"""Rebuild the drifting wall of screens at the top of the README.

    scripts/heavy.sh uv run --script scripts/readme_visuals.py

Runs this checkout as a separate demo app (free films, free music, invented TVs), photographs
every entry of TILES, and writes docs/readme/drift.svg and drift-phone.svg. Nothing in it comes
from a real library. Look at the contact sheet it prints before committing: the repo is public.

To show something new, add one line to TILES. Rules: DESIGN.md, "README visuals".
"""

import asyncio
import base64
import io
import json
import math
import os
import re
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

import certifi
import numpy as np
from mutagen.id3 import APIC, ID3, TALB, TCON, TIT2, TPE1, TPE2, TRCK
from PIL import Image, ImageDraw
from playwright.async_api import Browser, Locator, Page, Route, async_playwright
from playwright.async_api import Error as PlaywrightError

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "readme"
CACHE = (
    Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "sestudio-readme"
)
FILMS, MUSIC, STATE = CACHE / "films", CACHE / "music", CACHE / "state"
MAX_BYTES = 300_000

# ---------------------------------------------------------------- what the demo app holds

# Blender open movies (CC BY), from Wikimedia Commons. Only STAR is played, so only it is sharp.
STAR = "Spring (2019)"
COMMONS = {
    STAR: "Spring - Blender Open Movie.webm",
    "Sintel (2010)": "Sintel movie 4K.webm",
    "Big Buck Bunny (2008)": "Big Buck Bunny 4K.webm",
    "Tears of Steel (2012)": "Tears of Steel in 4k - Official Blender Foundation release.webm",
    "Cosmos Laundromat (2015)": "Cosmos Laundromat - First Cycle"
    " - Official Blender Foundation release.webm",
    "Elephants Dream (2006)": "Elephants Dream (2006).webm",
}
# How far each film of "Continue watching" got.
WATCHED = {
    STAR: 0.71,  # the player opens here, on a bright shot
    "Tears of Steel (2012)": 0.35,
    "Cosmos Laundromat (2015)": 0.7,
    "Sintel (2010)": 0.28,
}
# Public domain films, for "For you": the real one suggests films still in cinemas.
CLASSICS = {
    "Metropolis": 1927,
    "Nosferatu": 1922,
    "The General": 1926,
    "Night of the Living Dead": 1968,
    "The Cabinet of Dr. Caligari": 1920,
    "Charade": 1963,
}
# Kevin MacLeod (CC BY 4.0), as invented albums: genre, cover colours, tracks.
ALBUMS = {
    "Night Drive": (
        "Electronic",
        [(20, 14, 60), (230, 60, 130), (255, 170, 90)],
        [
            "Neon Laser Horizon",
            "Voxel Revolution",
            "Ethernight Club",
            "Newer Wave",
            "Cipher",
        ],
    ),
    "Warehouse": (
        "Electronic",
        [(6, 20, 38), (0, 170, 230), (120, 255, 210)],
        ["Raving Energy", "EDM Detection Mode", "Blippy Trance", "Werq"],
    ),
    "Slow Water": (
        "Ambient",
        [(10, 40, 48), (40, 150, 130), (240, 220, 160)],
        ["Chill Wave", "Dream Culture", "Equatorial Complex", "Pixelland"],
    ),
    "Lobby Hours": (
        "Jazz",
        [(50, 20, 16), (220, 110, 50), (250, 210, 150)],
        ["Local Forecast - Elevator", "Lobby Time", "Space Jazz", "Sneaky Snitch"],
    ),
}
TLS = ssl.create_default_context(cafile=certifi.where())
TVS = [
    {"name": "Living room TV", "udn": "uuid:demo-1"},
    {"name": "Bedroom TV", "udn": "uuid:demo-2"},
]


def read(url: str, data: object = None, method: str | None = None) -> bytes:
    body = None if data is None else json.dumps(data).encode()
    headers = {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}
    request = urllib.request.Request(url, body, headers, method=method)
    for wait in (20, 60, 120, 0):
        try:
            with urllib.request.urlopen(request, timeout=120, context=TLS) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or not wait:
                raise
            print(f"asked to slow down, waiting {wait} s", flush=True)
            time.sleep(wait)
    raise AssertionError  # the last try returns or raises


def download(url: str, to: Path) -> None:
    if to.exists():
        return
    to.parent.mkdir(parents=True, exist_ok=True)
    print("downloading", to.name, flush=True)
    part = to.with_suffix(".part")
    part.write_bytes(read(url))
    part.rename(to)


def film(title: str) -> None:
    to = FILMS / "demo_films" / "VO" / f"{title}.webm"
    if to.exists():
        return
    query = urllib.parse.urlencode(
        {
            "titles": f"File:{COMMONS[title]}",
            "action": "query",
            "prop": "videoinfo",
            "viprop": "derivatives",
            "format": "json",
        }
    )
    pages = json.loads(read(f"https://commons.wikimedia.org/w/api.php?{query}"))[
        "query"
    ]["pages"]
    sizes = {
        d.get("transcodekey"): d["src"]
        for d in next(iter(pages.values()))["videoinfo"][0]["derivatives"]
    }
    download(sizes["1080p.vp9.webm" if title == STAR else "240p.vp9.webm"], to)


def cover(seed: int, colours: list[tuple[int, int, int]]) -> bytes:
    """A drawn album cover: soft lights under wavy lines."""
    rng = np.random.default_rng(seed)
    n = 600
    y, x = np.mgrid[0:n, 0:n] / n
    img = np.ones((n, n, 3)) * np.array(colours[0])
    for i in range(6):
        cx, cy, s = rng.uniform(0, 1), rng.uniform(0.1, 1), rng.uniform(0.12, 0.32)
        light = np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s))[..., None] * 0.75
        img = img * (1 - light) + np.array(colours[1 + i % 2]) * light
    img *= (
        0.72
        + 0.28 * (np.sin((y + 0.12 * np.sin(x * 5 + seed)) * 38) * 0.5 + 0.5)[..., None]
    )
    out = io.BytesIO()
    Image.fromarray(img.clip(0, 255).astype("uint8")).save(out, "JPEG", quality=88)
    return out.getvalue()


def album(name: str) -> None:
    genre, colours, tracks = ALBUMS[name]
    art = cover(len(name), colours)
    for i, track in enumerate(tracks, 1):
        to = MUSIC / "Kevin MacLeod" / name / f"{i:02} {track}.mp3"
        if to.exists():
            continue
        raw = CACHE / "mp3" / f"{track}.mp3"
        site = "https://incompetech.com/music/royalty-free/mp3-royaltyfree/"
        download(site + urllib.parse.quote(track) + ".mp3", raw)
        ID3().save(raw)  # drop the site's own tags
        to.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(raw, to)
        tags = ID3()
        for tag in (
            TIT2(3, track),
            TPE1(3, "Kevin MacLeod"),
            TPE2(3, "Kevin MacLeod"),
            TALB(3, name),
            TRCK(3, str(i)),
            TCON(3, genre),
            APIC(3, "image/jpeg", 3, "", art),
        ):
            tags.add(tag)
        tags.save(to)


def tmdb_key() -> str:
    """The key released wheels carry; a checkout has none, and films would have no posters."""
    if key := os.environ.get("TMDB_API_KEY"):
        return key
    files = json.loads(read("https://pypi.org/pypi/sestudio/json"))["urls"]
    wheel = next(f["url"] for f in files if f["packagetype"] == "bdist_wheel")
    with zipfile.ZipFile(io.BytesIO(read(wheel))) as z:
        found = re.search(
            r"TMDB_API_KEY\s*=\s*[\"'](\w+)",
            z.read("sestudio/_tmdb_default.py").decode(),
        )
    if not found:
        sys.exit(
            "No TMDB key in the released wheel. Set TMDB_API_KEY and run this again."
        )
    return found[1]


def fonts() -> Path:
    """Roboto as the system font, as on an Android phone, whatever this machine has."""
    repo = (
        "https://github.com/google/fonts/raw/main/ofl/roboto/Roboto%5Bwdth,wght%5D.ttf"
    )
    download(repo, CACHE / "fonts" / "Roboto.ttf")
    conf = CACHE / "fonts.conf"
    rule = (
        "<match target='pattern'><edit name='family' mode='prepend' binding='strong'>"
    )
    conf.write_text(
        "<fontconfig><include ignore_missing='yes'>/etc/fonts/fonts.conf</include>"
        f"<dir>{CACHE / 'fonts'}</dir><cachedir>{CACHE / 'fontcache'}</cachedir>"
        f"{rule}<string>Roboto</string></edit></match></fontconfig>"
    )
    return conf


# ---------------------------------------------------------------- the demo app


def start(port: int) -> subprocess.Popen[bytes]:
    shutil.rmtree(STATE, ignore_errors=True)
    STATE.mkdir(parents=True)
    video = {"id": "local", "kind": "folder", "label": "This PC", "path": str(FILMS)}
    music = {"id": "music", "kind": "folder", "label": "Music", "path": str(MUSIC)}
    config = {
        "output_root": str(FILMS),
        "lang": "vo",
        "storages": [
            video | {"roles": ["video"], "download": True},
            music | {"roles": ["music"], "download": False},
        ],
    }
    (STATE / "config.json").write_text(json.dumps(config))
    env = os.environ | {
        "SESTUDIO_CONFIG": str(STATE / "config.json"),
        "SESTUDIO_DB": str(STATE / "library.db"),
        "SESTUDIO_KEY_DIR": str(STATE),
        "SESTUDIO_WATCHERS": "0",
        "SESTUDIO_DEFAULT_TMDB_API_KEY": tmdb_key(),
        "HOSTNAME": "demo",
    }
    # The README is in English; the app asks TMDB for French posters and genres.
    run = (
        "import sestudio.tmdb as t; t._LANG = 'en-US'; find = t.search_page;"
        " t.search_page = lambda client, kind, query, lang: find(client, kind, query, 'en-US');"
        " from sestudio.cli import main; main()"
    )
    flags = [
        "--host",
        "127.0.0.1",
        "--http-port",
        str(port),
        "--no-https",
        "--no-resolve",
    ]
    return subprocess.Popen(
        ["uv", "run", "--no-sync", "python", "-c", run, "serve", *flags],
        cwd=ROOT,
        env={k: v for k, v in env.items() if k != "VIRTUAL_ENV"},
        stdout=(STATE / "log").open("wb"),
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )


def until(what: str, ready: Callable[[], object], seconds: int) -> object:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            if got := ready():
                return got
        except OSError:
            pass
        time.sleep(1)
    sys.exit(f"The demo app never got there: {what}. Its log: {STATE / 'log'}")


def seed(api: str) -> list[dict[str, object]]:
    """Fill the demo app; returns the films for "For you"."""
    until("start", lambda: read(f"{api}/health"), 90)
    found = until(
        "posters for every film",
        lambda: (
            (d := json.loads(read(f"{api}/downloaded")))
            and len(d) == len(COMMONS)
            and all((x.get("meta") or {}).get("poster") for x in d)
            and d
        ),
        90,
    )
    films = {d["name"]: d for d in found}  # type: ignore[attr-defined]
    now = int(time.time() * 1000)
    for i, (title, part) in enumerate(WATCHED.items()):
        name = title.split(" (")[0]
        length = films[name]["files"][0]["duration"] or 600
        entry = {
            "series": title,
            "season": 0,
            "number": 0,
            "title": name,
            "poster_url": films[name]["meta"]["poster"],
            "page_url": f"downloaded:{title}|0",
            "lang": "vo",
            "source": "downloaded",
            "seasonEpisodes": 0,
            "position": length * part,
            "duration": length,
            "watched": False,
            "updatedAt": now - i * 3_600_000,
        }
        key = urllib.parse.quote(f"{title}|S0|E0", safe="")
        read(f"{api}/library/watch/{key}", entry, "PUT")
    cards = []
    for title, year in CLASSICS.items():
        hits = json.loads(read(f"{api}/tmdb/titles?q={urllib.parse.quote(title)}"))
        hit = next(h for h in hits if h["poster"] and abs((h["year"] or 0) - year) <= 1)
        cards.append(
            {
                "title": title,
                "year": year,
                "tmdb_id": hit["id"],
                "kind": "movie",
                "poster_url": hit["poster"],
                "rating": hit["rating"],
            }
        )
    return cards


# ---------------------------------------------------------------- scenes: how to get there


async def settle(page: Page) -> None:
    """Pictures loaded, nothing focused, no tooltip."""
    await page.mouse.move(0, 0)
    await page.evaluate("document.activeElement?.blur()")
    await page.wait_for_function(
        "[...document.images].every(i => { const b = i.getBoundingClientRect();"
        " return i.complete || !b.width || b.top > innerHeight || b.left > innerWidth })"
    )
    await page.wait_for_timeout(1200)


async def home(page: Page) -> None:
    await page.goto("#/home")
    await page.get_by_role("region", name="For you").locator("img").first.wait_for()


async def media(page: Page) -> None:
    await page.goto("#/media")
    await page.get_by_role("region", name="Films").wait_for()
    # The app draws these from the films the first time they are asked for.
    await page.wait_for_function(
        "n => { const i = [...document.querySelectorAll('section[aria-label=Continue] img')];"
        " return i.length >= n && i.every(x => x.complete && x.naturalWidth) }",
        arg=len(WATCHED),
    )


async def film_playing(page: Page) -> None:
    title = urllib.parse.quote_plus(STAR)
    await page.goto(
        f"#/watch?u=downloaded%3A{title}%7C0&t={title}&lang=vo&src=downloaded"
    )
    await page.wait_for_function(
        "(v => v && v.readyState >= 3 && v.currentTime > 5)(document.querySelector('video'))"
    )


async def film_alone(page: Page) -> None:
    """One still picture of the film: no controls, no black bars."""
    await film_playing(page)
    await page.add_style_tag(
        content="body * { visibility: hidden }"
        " video { visibility: visible !important; object-fit: cover !important }"
    )
    await page.evaluate(
        "() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 331 }"
    )
    await page.wait_for_function(
        "(v => !v.seeking && v.readyState >= 2)(document.querySelector('video'))"
    )


async def send_to_tv(page: Page) -> None:
    await film_playing(page)
    await page.get_by_role("button", name="Send to TV").last.click()
    await page.get_by_text(str(TVS[0]["name"])).first.click()


async def library(page: Page) -> None:
    await page.goto("#/music")
    await page.get_by_role("button", name=re.compile("^Play all")).first.wait_for()


async def track(page: Page) -> None:
    await library(page)
    await page.locator("[data-tape-track]").nth(1).click()
    await page.wait_for_timeout(2000)


async def music_player(page: Page) -> None:
    """The queue lives on the server, so only the first caller has to fill it."""
    await page.goto("#/music")
    opener = page.get_by_role(
        "button", name=re.compile("^(Open|Expand) the player")
    ).last
    try:
        await opener.wait_for(timeout=4000)
    except PlaywrightError:
        await page.get_by_role(
            "button", name=re.compile("^Play (all|Kevin)")
        ).first.click()
    await opener.click()
    await page.wait_for_timeout(5000)
    pause = page.get_by_role("dialog").get_by_role("button", name="Pause", exact=True)
    if await pause.count():
        await pause.first.click()


# ---------------------------------------------------------------- the tiles


@dataclass(frozen=True)
class Tile:
    name: str
    device: str  # "desktop" or "phone"
    scene: Callable[[Page], Awaitable[None]]
    find: Callable[[Page], Locator] | None = None  # None: the whole screen
    shape: float | None = None  # width / height to keep, from the top centre


def poster(title: str) -> Callable[[Page], Locator]:
    return lambda p: (
        p.get_by_role("region", name="Films")
        .locator("button, a")
        .filter(has_text=title)
        .locator("img")
    )


def tape(page: Page) -> Locator:
    track = page.locator("[data-tape-track]").first
    return track.locator("xpath=ancestor::*[contains(@class, 'overflow-x-auto')][1]")


# One line each. They fill the columns in this order, so mix tall and wide, film and music.
TILES = [
    Tile("home", "phone", home),
    Tile("tape", "desktop", library, tape),
    Tile("music", "phone", music_player),
    Tile("send-to-tv", "desktop", send_to_tv, lambda p: p.get_by_role("dialog").last),
    Tile(
        "queue",
        "desktop",
        music_player,
        lambda p: p.get_by_role("dialog").locator("section"),
    ),
    Tile("film", "desktop", film_alone, lambda p: p.locator("video"), 1.6),
    Tile("poster-spring", "desktop", media, poster("Spring")),
    Tile(
        "track",
        "desktop",
        track,
        lambda p: p.get_by_role("complementary", name="Track details"),
        0.8,
    ),
    Tile("poster-bunny", "desktop", media, poster("Big Buck Bunny")),
    Tile("poster-sintel", "desktop", media, poster("Sintel")),
    Tile(
        "resume",
        "desktop",
        media,
        lambda p: p.get_by_role("button", name="Play Tears of Steel"),
    ),
    Tile("poster-cosmos", "desktop", media, poster("Cosmos Laundromat")),
]
DEVICES = {
    "desktop": {"viewport": {"width": 1440, "height": 900}, "device_scale_factor": 1.5},
    "phone": {
        "viewport": {"width": 390, "height": 844},
        "device_scale_factor": 2,
        "is_mobile": True,
        "has_touch": True,
    },
}


async def cut(page: Page, screen: Image.Image, tile: Tile) -> Image.Image:
    """The tile's element, cut out of a picture of the whole screen."""
    if not tile.find:
        return screen
    target = tile.find(page).first
    await target.wait_for(timeout=5000)
    box = await target.bounding_box()
    assert box
    scale = float(DEVICES[tile.device]["device_scale_factor"])
    left, top = max(0, box["x"]), max(0, box["y"])
    right = min(screen.width / scale, box["x"] + box["width"])
    bottom = min(screen.height / scale, box["y"] + box["height"])
    if tile.shape:
        width = min(right - left, (bottom - top) * tile.shape)
        left += (right - left - width) / 2
        right, bottom = left + width, top + width / tile.shape
    if right - left < 40 or bottom - top < 40:
        raise PlaywrightError(f"{tile.name} is off the screen")
    return screen.crop(tuple(round(v * scale) for v in (left, top, right, bottom)))


async def shoot(
    browser: Browser, url: str, foryou: list[dict[str, object]]
) -> dict[str, Image.Image]:
    shots: dict[str, Image.Image] = {}
    lost: list[str] = []

    def answer(route: Route, value: object) -> Awaitable[None]:
        return route.fulfill(json=value)

    async def visit(
        device: str, scene: Callable[[Page], Awaitable[None]], tiles: list[Tile]
    ) -> None:
        context = await browser.new_context(base_url=url, **DEVICES[device])
        # What would come from the network at home, or from sites showing films still in cinemas.
        group = {
            "because": {"title": "Spring", "tmdb_id": 593048, "kind": "movie"},
            "items": foryou,
        }
        await context.route(
            "**/api/home/foryou*", lambda r: answer(r, {"groups": [group]})
        )
        await context.route("**/api/catalogs/*/shelves*", lambda r: answer(r, []))
        await context.route("**/api/cast/dlna/renderers*", lambda r: answer(r, TVS))
        # Playing must not move the places in "Continue watching".
        await context.route("**/api/library/watch/*", lambda r: answer(r, {}))
        page = await context.new_page()
        page.set_default_timeout(25_000)
        began = time.monotonic()
        try:
            await scene(page)
            await settle(page)
            screen = Image.open(io.BytesIO(await page.screenshot())).convert("RGB")
            for tile in tiles:
                shots[tile.name] = await cut(page, screen, tile)
        except PlaywrightError as e:
            missing = [t.name for t in tiles if t.name not in shots]
            seen = CACHE / f"lost-{scene.__name__}-{device}.png"
            await page.screenshot(path=seen)
            lost.append(
                f"{', '.join(missing)}: {str(e)[:300]}\n    What was there: {seen}"
            )
        print(
            f"{scene.__name__} on {device}: {time.monotonic() - began:.0f} s",
            flush=True,
        )
        await context.close()

    visits: dict[tuple[str, Callable[[Page], Awaitable[None]]], list[Tile]] = {}
    for tile in TILES:
        visits.setdefault((tile.device, tile.scene), []).append(tile)
    # Playing goes last and one at a time: the queue is shared, and one film has one player.
    playing = [k for k in visits if k[1] in (film_alone, send_to_tv, music_player)]
    await asyncio.gather(*(visit(*k, visits[k]) for k in visits if k not in playing))
    for k in playing:
        await visit(*k, visits[k])
    if lost:
        sys.exit("Nothing written. Fix these tiles in TILES:\n  " + "\n  ".join(lost))
    return {t.name: shots[t.name] for t in TILES}


# ---------------------------------------------------------------- the drifting wall

GAP, TILT, SPEED = 14, 9, 18  # px, degrees, px per second


def wall(
    width: int, height: int, columns: int, column: int, shots: dict[str, Image.Image]
) -> str:
    """An SVG that moves by itself: no player, no script, still for visitors who ask for that."""
    tilt = math.radians(TILT)
    reach = width / 2 * math.sin(tilt) + height / 2 * math.cos(
        tilt
    )  # half the height to cover
    stacks: list[list[tuple[str, float]]] = [[] for _ in range(columns)]
    tall = [0.0] * columns
    defs = css = body = ""
    for name, shot in shots.items():
        h = column * shot.height / shot.width
        c = tall.index(min(tall))
        stacks[c].append((name, tall[c]))
        tall[c] += h + GAP
        small = shot.resize((2 * column, round(2 * h)), Image.Resampling.LANCZOS)
        raw = io.BytesIO()
        small.save(raw, "WEBP", quality=70, method=6)
        data = base64.b64encode(raw.getvalue()).decode()
        defs += (
            f'<clipPath id="c-{name}"><rect width="{column}" height="{h:.1f}" rx="9"/></clipPath>'
            f'<image id="{name}" width="{column}" height="{h:.1f}" clip-path="url(#c-{name})"'
            f' href="data:image/webp;base64,{data}"/>'
        )
    left = -(columns * (column + GAP) - GAP) / 2
    for c, stack in enumerate(stacks):
        one = "".join(f'<use href="#{name}" y="{y:.1f}"/>' for name, y in stack)
        copies = math.ceil(2 * reach / tall[c]) + 1
        every = "".join(
            f'<g transform="translate(0 {i * tall[c]:.1f})">{one}</g>'
            for i in range(copies)
        )
        ends = [0.0, -tall[c]][:: -1 if c % 2 else 1]
        css += (
            f"@keyframes k{c}{{from{{transform:translateY({ends[0]:.1f}px)}}"
            f"to{{transform:translateY({ends[1]:.1f}px)}}}}"
            f".k{c}{{animation:k{c} {tall[c] / SPEED:.0f}s linear infinite}}"
        )
        x = left + c * (column + GAP)
        body += f'<g transform="translate({x:.1f} {-reach:.1f})"><g class="k{c}">{every}</g></g>'
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}"'
        f' height="{height}" role="img" aria-label="Screens of sestudio drifting by">'
        f"<style>{css}@media (prefers-reduced-motion:reduce){{*{{animation:none!important}}}}</style>"
        f'<defs>{defs}<clipPath id="wall"><rect width="{width}" height="{height}" rx="18"/></clipPath>'
        f'</defs><g clip-path="url(#wall)"><rect width="{width}" height="{height}" fill="#071119"/>'
        f'<g transform="translate({width / 2} {height / 2}) rotate(-{TILT})">{body}</g></g></svg>'
    )


def contact_sheet(shots: dict[str, Image.Image]) -> Path:
    sheet = Image.new("RGB", (4 * 480, math.ceil(len(shots) / 4) * 500), "#333")
    for i, (name, shot) in enumerate(shots.items()):
        small = shot.copy()
        small.thumbnail((470, 470))
        sheet.paste(small, (i % 4 * 480, i // 4 * 500 + 20))
        ImageDraw.Draw(sheet).text((i % 4 * 480 + 4, i // 4 * 500 + 4), name)
    to = CACHE / "tiles.jpg"
    sheet.save(to, quality=88)
    return to


async def photograph(
    url: str, foryou: list[dict[str, object]]
) -> dict[str, Image.Image]:
    # Chrome itself: Playwright's own Chromium cannot play every film format.
    chrome = shutil.which("google-chrome") or shutil.which("google-chrome-stable")
    if not chrome:
        sys.exit("Google Chrome is needed to play the film, and it is not on the PATH.")
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=chrome,
            env=os.environ | {"FONTCONFIG_FILE": str(fonts())},
            args=[
                "--autoplay-policy=no-user-gesture-required",
                "--mute-audio",
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
            ],
        )
        try:
            return await shoot(browser, url, foryou)
        finally:
            await browser.close()


def main() -> None:
    for title in COMMONS:  # one at a time: Wikimedia refuses more
        film(title)
    for name in ALBUMS:
        album(name)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    app = start(port)
    try:
        url = f"http://127.0.0.1:{port}/"
        foryou = seed(url + "api")
        until(
            "analysis of the music",
            lambda: (
                (s := json.loads(read(url + "api/music/analysis/status")))["done"]
                and not s["running"]
            ),
            180,
        )
        shots = asyncio.run(photograph(url, foryou))
    finally:
        os.killpg(app.pid, signal.SIGTERM)
        app.wait()
    walls = {
        "drift.svg": wall(830, 500, 4, 232, shots),
        "drift-phone.svg": wall(358, 460, 3, 168, shots),
    }
    for name, svg in walls.items():
        if len(svg) > MAX_BYTES:
            sys.exit(
                f"Nothing written: {name} is {len(svg)} bytes, over {MAX_BYTES}. Drop a tile."
            )
    OUT.mkdir(parents=True, exist_ok=True)
    for name, svg in walls.items():
        (OUT / name).write_text(svg + "\n")
        print(f"{OUT / name}: {len(svg) // 1000} KB")
    print(f"Check that nothing personal shows: {contact_sheet(shots)}")


if __name__ == "__main__":
    main()
