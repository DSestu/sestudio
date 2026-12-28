"""What the videos on disk are, read from their names (docs/SPEC-media.md §4).

Pure rules, applied to a listing each time it is served rather than when a disk is
walked: a kept listing, another server's files and a name the user corrected all go
through them, and no disk is read again when a rule changes.
"""

from __future__ import annotations

import dataclasses
import re
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Iterable
from functools import lru_cache
from pathlib import PurePosixPath
from typing import Any, NamedTuple

from sestudio import downloaded
from sestudio.downloaded import DownloadedFile


class Name(NamedTuple):
    """A file or folder name without what the release added to it."""

    title: str
    #: 0 when it carries none.
    year: int = 0


# --- cleaning ---------------------------------------------------------------------

_EXT = "avi|mkv|mp4|mpg|divx"
# Where a name stops being a title: from the first of these words on, a release says
# how it was made. None of them is a word a title is likely to hold after its first.
_TAG = re.compile(
    r"""(?<![^\W_])(?:
      (?:(?:true|sub|vost)?french|vf[fiq2]?|v[of]|fr|vost(?:fr|a|en)?|multi(?:truefrench)?|fansub|dual
         |subforced|version\ (?:fr|francaise|anglaise|internationale|longue)|integrale)
      |(?:480|576|720|1080|1440|2160)[pi]|4k|uhd|hdr\d*\w*|sdr|10\ ?bits?|8\ ?bits?
      |(?:dvd|br|bd|web|hd|hdtv|tv|webri|vhs)\ ?-?ri+p+(?:ped)?|dvd(?:scr|r)?|blu\ ?-?ray|web\ ?-?dl|web
      |hdlight|hdtv|hdcam|cam|ts|r5|scr(?:eener)?|remux
      |[xh]\ ?26[45]|hevc|avc|xvid|divx|av1|ac3|e?ac3|dts|aac|mp3|truehd|atmos|ddp?a?\d.*
      |repack|proper|unrated|limited|stv|custom|complete|extended|remastered|imax|unite\ speciale|ai\ enhanced|svp
      |[12]cd|for\ wawa.*|(?:up\ ?|ripped\ )by.*|sortie\ .*|by\ (?!the\ )(?:\S*\d.*|\S+(?:$|\ (?:for|sur|www|\d).*))|par\ \S*\d\S*$
      |www\ .*|zone\ telechargement.*|wawacity.*|torrent911.*
      )(?![^\W_])""",
    re.IGNORECASE | re.VERBOSE,
)
_YEAR = re.compile(r"(?<!\d)(19[2-9]\d|20[0-3]\d)(?!\d)")
#: A site's own tag, wherever it is written.
_SITE = re.compile(
    r"www\.[\w-]+(?:\.\w{2,4})?|[\w-]+\.(?:com|net|org|pm|cx)(?![\w'])",
    re.IGNORECASE,
)
_DISC = re.compile(r"[\s\-_(]*\b(?:cd|disc|dvd)\s?(\d)\b\)?", re.IGNORECASE)
_SEASON = re.compile(
    r"\b(?:s(?:eason|aison)?\s*(\d{1,2})(?:\s*-?\s*s\d{1,2})?|(?:integrale|complete)\s*s?\d*)\b.*$",
    re.IGNORECASE,
)
_STORAGE_PREFIX = re.compile(r"^[a-z][0-9a-f]{6}:")
_ELISION = re.compile(r"\b([LDJNSCM]|Qu) (?=[aeiouyhàâéèêîôœ]\w)", re.IGNORECASE)


def _plain(text: str) -> str:
    """Accents off, one character for one, so an index in it is one in *text*."""
    out = (unicodedata.normalize("NFD", c)[0] for c in text)
    return "".join(out)


@lru_cache(maxsize=20_000)
def clean(raw: str) -> Name:
    """The title in a release name, and its year: "The.Gorge.2025.Multi.WEBRIP-X" is
    "The Gorge", 2025. A name that is nothing but tags is returned as it is."""
    text = unicodedata.normalize("NFC", _STORAGE_PREFIX.sub("", raw))
    text = re.sub(rf"\.(?:{_EXT})$", "", text, flags=re.IGNORECASE)
    text = re.sub(r"[\[{][^\]}]*[\]}]", " ", text) if re.sub(r"[\[{][^\]}]*[\]}]", "", text).strip(" -_.") else re.sub(r"[\[\]{}]", " ", text)  # fmt: skip
    text = re.sub(r"^\s*zt\W+", "", _site(text), flags=re.IGNORECASE)
    # Dots and underscores stand for spaces, but for those of "10,5" or "Mr. X".
    if text.count(".") > 1 or " " not in text.strip():
        text = text.replace(".", " ")
    text = re.sub(r"_+", " ", text)
    text = re.sub(r"\s+", " ", text).strip(" -~.")
    whole = text

    # A year in brackets, or the last one before the tags.
    year = 0
    cut = next((m.start() for m in _TAG.finditer(_plain(text)) if m.start() > 0), None)
    head = text if cut is None else text[:cut]
    years = [m for m in _YEAR.finditer(head) if m.start() > 0 and head[: m.start()].strip(" (-")]  # fmt: skip
    if years:
        last = years[-1]
        year = int(last[0])
        rest = head[last.end() :].strip(" )-.")
        head = f"{head[: last.start()].rstrip(' (')} {rest}".strip()
    elif cut is not None and (late := _YEAR.search(text, cut)):
        year = int(late[0])
    head = _DISC.sub("", head)
    head = re.sub(r"\((?:[^)]*)$|\([^)]*\)", " ", head) if re.sub(r"\([^)]*\)?", "", head).strip() else head  # fmt: skip
    title = re.sub(r"\s+", " ", head).strip(" -~.,_'") or whole
    title = _ELISION.sub(lambda m: f"{m[1]}'", title)
    if title.islower():
        title = title[0].upper() + title[1:]
    return Name(title, year)


def _site(text: str) -> str:
    """*text* without the sites named in it, unless one is all it holds."""
    bare = _SITE.sub(" ", text)
    return bare if re.search(r"\w{2}", bare) else text


@lru_cache(maxsize=20_000)
def clean_folder(raw: str) -> Name:
    """The show a folder names: "12.Monkeys.S01.1080p.BluRay" is "12 Monkeys"."""
    name = clean(raw)
    # The season goes last: `clean` has already turned its dots into spaces.
    title = _SEASON.sub("", _plain(name.title))
    title = name.title[: len(title)].strip(" -~.,_(")
    return Name(title or name.title, name.year)


_ROMAN = {"ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6", "vii": "7", "viii": "8"}  # fmt: skip
_AND = frozenset({"and", "et"})


@lru_cache(maxsize=50_000)
def fold(text: str) -> str:
    """What two spellings of one title share: no case, accents, spaces, punctuation
    or "and", and "IV" is "4"."""
    text = text.replace("œ", "oe").replace("Œ", "oe")
    plain = unicodedata.normalize("NFKD", text).lower()
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    words = re.findall(r"[^\W_]+", re.sub(r"['’`]", "", plain))
    return "".join(_ROMAN.get(w, w) for w in words if w not in _AND)


# --- recordings -------------------------------------------------------------------

# `Du champ au fourneau 2025_12_08_16_37_00 - Les champignons`
_STAMPED = re.compile(
    r"^(?P<name>.+?)[ _](?P<y>20\d\d)_(?P<m>\d\d)_(?P<d>\d\d)_(?P<H>\d\d)_(?P<M>\d\d)_\d\d"
    r"(?:\s*-\s*(?P<sub>.+))?$"
)
# `W9 - Seul sur Mars - 09-01-2025 21h12 02h37 (824)`, as a Freebox writes them.
_CHANNEL = re.compile(
    r"^(?P<channel>.+?) - (?P<name>.+?)(?: \((?P<sub>[^()]*(?:\([^()]*\))?[^()]*)\))?"
    r" - (?P<d>\d\d)-(?P<m>\d\d)-(?P<y>20\d\d) (?P<H>\d\d)h(?P<M>\d\d)\b.*$"
)


class Recording(NamedTuple):
    name: str
    #: What was on: "La fabrication du beurre", or "".
    sub: str
    #: ISO, to the minute.
    at: str


def recording(stem: str) -> Recording | None:
    """What a TV recording says of itself, or None for any other name."""
    m = _STAMPED.match(stem) or _CHANNEL.match(stem)
    if not m:
        return None
    at = "{y}-{m}-{d}T{H}:{M}".format(**m.groupdict())
    return Recording(m["name"].strip(" -"), (m["sub"] or "").strip(" -."), at)


# --- numbered folders ---------------------------------------------------------------

# How a file of a numbered folder says its number, the surest first.
_NUMBERINGS = (
    re.compile(r"(?:^|[^\w])ep(?:isode|\.)?[\s._-]*(\d{1,4})(?!\d)[\s._-]*(.*)$", re.I),
    re.compile(r"^(\d{1,4})(?:[\s,._-]+(.*))?$"),
    re.compile(r"^.+?\s+-\s+(\d{2,4})\s+-\s+(.+)$"),
    re.compile(r"^.+?\s+(\d{2,4})\s+-\s+(.+)$"),
)
_LEAST = 3
_SHARE = 0.8


def numbers(stems: list[str]) -> list[tuple[int, str] | None] | None:
    """The number and title of each file of a numbered folder, None for one that is
    not numbered; None when the folder is not one.

    Names that carry years are films someone ranked, not episodes.
    """
    if len(set(stems)) < _LEAST:
        return None
    if sum(bool(clean(s).year) for s in stems) > len(stems) / 2:
        return None
    for pattern in _NUMBERINGS:
        found = [pattern.search(_plain(s)) and _matched(pattern, s) for s in stems]
        said = [f for f in found if f]
        if len(said) < len(stems) * _SHARE:
            continue
        # The same number on most of them is part of the title, not an episode's.
        if len({n for n, _ in said}) < len({s.lower() for s in stems}) * _SHARE:
            continue
        return found
    prefix = downloaded.numbered_run(sorted(set(stems)))
    if prefix is None:
        return None
    return [
        (downloaded.trailing_number(s.lower(), prefix, i), "")
        for i, s in enumerate(stems, 1)
    ]


def _matched(pattern: re.Pattern[str], stem: str) -> tuple[int, str]:
    m = pattern.search(_plain(stem))
    assert m
    return int(m[1]), clean(stem[m.start(2) :]).title if (m[2] or "").strip() else ""


def _in_season(stems: list[str]) -> list[tuple[int, str] | None] | None:
    """The same in a season's folder, where a bare number can only be an episode's:
    "Show 01_Saison 6"."""
    found = [re.search(r"\s(\d{1,3})(?!\d)", s) for s in stems]
    told = {int(m[1]) for m in found if m}
    if len(told) < max(2, len(stems)):
        return None
    return [(int(m[1]), "") if m else None for m in found]


def _part(folder: str) -> tuple[str, int] | None:
    """What comes before the number in "Saga 08 - Alliance", and that number. None
    for "Show S02": that one names its show itself."""
    if _SEASON.search(_plain(folder)):
        return None
    m = re.match(r"^(.*?[^\W\d_])[\s._-]*(\d{1,3})(?!\d)", _plain(folder))
    return (fold(m[1]), int(m[2])) if m else None


# --- a storage's files --------------------------------------------------------------


@dataclasses.dataclass(frozen=True)
class Said:
    """What the names say about one file."""

    file: DownloadedFile
    #: Its show's or film's name, to show and to look up.
    name: str
    year: int = 0
    #: The key's parts before the rules renumbered it: ``(series, season, number)``.
    was: tuple[str, int, int] | None = None
    #: The folder it is in, for a show kept in parts ("Saga 05 - Thriller Bark").
    part: str = ""
    #: When it was recorded from the TV.
    recorded: str = ""
    #: Which disc of a film cut in several.
    disc: int = 0
    #: What the user said it is, when they did (see `fix_of`).
    fix: dict[str, Any] | None = None


def _stem(file: DownloadedFile) -> str:
    name = PurePosixPath(file.path).name
    stem = name.rsplit(".", 1)[0]
    if file.ai_fps or file.height or file.speed != 1:
        stem = downloaded.version_of(stem)[0]
    return stem


def _parent(path: str) -> str:
    return path.rpartition("/")[0]


def _above(path: str) -> list[str]:
    """The folders *path* is in, the nearest first."""
    out = []
    while path := _parent(path):
        out.append(path)
    return out


def fix_of(fixes: dict[str, dict[str, Any]], key: str) -> dict[str, Any] | None:
    """What the user said the file of this key is: about itself, else about the
    nearest folder it is in, which is kept with a "/" at its end."""
    for place in (key, *(f"{folder}/" for folder in _above(key))):
        if place in fixes:
            return fixes[place]
    return None


def places(asked: set[str], everything: Iterable[str]) -> set[str]:
    """Where an answer about the files *asked* is kept: the folders that hold nothing
    else, so that it covers what is added there later. A file that is alone, or among
    others, is its own place."""
    if len(asked) == 1:
        return set(asked)
    mixed = {folder for p in everything if p not in asked for folder in _above(p)}
    shared = set.intersection(*({*_above(p)} for p in asked))
    top = max(shared, key=len, default="")
    # A show's only season: the next one goes beside it.
    if top and _SEASON.fullmatch(_plain(PurePosixPath(top).name)):
        top = _parent(top) or top
    out = set()
    for path in asked:
        best = path
        for folder in _above(path):
            if folder in mixed or len(folder) < len(top):
                break
            best = f"{folder}/"
        out.add(best)
    return out


def arrange(
    files: Iterable[DownloadedFile],
    fixes: dict[str, dict[str, Any]] | None = None,
    prefix: str = "",
) -> list[Said]:
    """What the videos of one storage are: the numbered ones become episodes of the
    show their folder names, and every file gets a clean name. What the user said
    (*fixes*, by key: *prefix* and the path) wins over the names."""
    said = _arrange(files)
    if not fixes:
        return said
    return [_fixed(one, fix_of(fixes, prefix + one.file.path)) for one in said]


def _fixed(one: Said, fix: dict[str, Any] | None) -> Said:
    if not fix or fix["as"] == "auto":
        return one
    file, stem = one.file, _stem(one.file)
    if fix["as"] == "show":
        if file.is_film:
            file = _moved(file, file.series, 1, 0, file.title)
    elif not file.is_film:
        file = _moved(file, stem, 0, 0, stem)
    moved = _was(one.file, file.series, file.season, file.number)
    said = dataclasses.replace(one, file=file, fix=fix, was=moved or one.was)
    if fix["as"] == "separate":
        name = clean(stem)
        return dataclasses.replace(
            said, name=name.title, year=name.year, part="", recorded="", disc=0
        )
    return dataclasses.replace(said, name=fix["name"])


def _arrange(files: Iterable[DownloadedFile]) -> list[Said]:
    said: list[Said] = []
    loose: dict[str, list[DownloadedFile]] = defaultdict(list)
    episodes: dict[str, list[DownloadedFile]] = defaultdict(list)
    for file in files:
        stem = _stem(file)
        taped = recording(stem)
        if taped:
            said.append(_taped(file, stem, taped))
        elif downloaded.episode_of(stem):
            episodes[_parent(file.path)].append(file)
        else:
            loose[_parent(file.path)].append(file)

    for files_here in episodes.values():
        said += _episodes(files_here)

    shows: dict[str, list[tuple[DownloadedFile, int, str]]] = {}
    for folder, here in loose.items():
        stems = [_stem(f) for f in here]
        run = numbers(stems) if folder else None
        if run is None and all(f.season and not f.number for f in here):
            run = _in_season(stems)
        if run is None:
            said += [_film(f) for f in here]
            continue
        shows[folder] = []
        for f, found in zip(here, run, strict=True):
            if found:
                shows[folder].append((f, *found))
            else:
                said.append(_film(f))

    tops = _tops(set(shows), {_parent(s.file.path) for s in said} | set(episodes))
    for top, folders in tops.items():
        said += _show(top, {folder: shows[folder] for folder in folders})
    return said


def _taped(file: DownloadedFile, stem: str, taped: Recording) -> Said:
    episode = downloaded.episode_of(taped.sub)
    if episode is None:
        # Stays the one title it was: nothing numbers it.
        return Said(
            _moved(file, stem, 0, 0, taped.sub or taped.name),
            taped.name,
            was=_was(file, stem, 0, 0),
            recorded=taped.at,
        )
    season, number, title = episode
    return Said(
        _moved(file, taped.name, season, number, title or taped.name),
        taped.name,
        was=_was(file, taped.name, season, number),
        recorded=taped.at,
    )


def _moved(
    file: DownloadedFile, series: str, season: int, number: int, title: str
) -> DownloadedFile:
    return dataclasses.replace(
        file, series=series, season=season, number=number, title=title
    )


def _was(
    file: DownloadedFile, series: str, season: int, number: int
) -> tuple[str, int, int] | None:
    old = (file.series, file.season, file.number)
    return None if old == (series, season, number) else old


def _episodes(files: list[DownloadedFile]) -> list[Said]:
    """Files that say their episode. The name before it is the show's, else its
    folder's is. A folder holding several shows is none of them."""
    names = [clean(downloaded.before_episode(_stem(f))) for f in files]
    told = Counter(fold(n.title) for n in names if fold(n.title))
    mixed = len(told) > 1 and told.most_common(1)[0][1] < len(files) * _SHARE
    out = []
    for file, own in zip(files, names, strict=True):
        name = own if fold(own.title) else clean_folder(file.series)
        if mixed and fold(own.title):
            series = own.title
            moved = dataclasses.replace(file, series=series)
            out.append(Said(moved, own.title, own.year, _was(file, series, file.season, file.number)))  # fmt: skip
        else:
            out.append(Said(file, name.title, name.year))
    return out


def _film(file: DownloadedFile) -> Said:
    stem = _stem(file)
    if file.season:  # in a season's folder, with nothing to number it by
        name = clean_folder(file.series)
        return Said(file, name.title, name.year)
    name = clean(stem)
    disc = _DISC.search(stem)
    return Said(file, name.title, name.year, disc=int(disc[1]) if disc else 0)


def _tops(numbered: set[str], other: set[str]) -> dict[str, list[str]]:
    """Each show's folder, and the numbered folders it is made of.

    A folder that holds nothing but numbered folders, themselves numbered alike
    ("Saga 01", "Saga 02"), is the show, and they are its parts. So on upwards.
    """
    top_of = {folder: folder for folder in numbered}
    everything = numbered | other
    while True:
        by_parent: dict[str, set[str]] = defaultdict(set)
        for top in set(top_of.values()):
            if "/" in top:
                by_parent[_parent(top)].add(top)
        for parent, children in by_parent.items():
            under = {f for f in everything if f == parent or f.startswith(f"{parent}/")}
            parts = [_part(PurePosixPath(c).name) for c in children]
            if (
                len(children) > 1
                and all(
                    any(f == c or f.startswith(f"{c}/") for c in children)
                    for f in under
                )  # fmt: skip
                and all(parts)
                and len({p[0] for p in parts if p}) == 1
            ):
                for folder, top in top_of.items():
                    if top in children:
                        top_of[folder] = parent
                break
        else:
            out: dict[str, list[str]] = defaultdict(list)
            for folder in sorted(top_of):
                out[top_of[folder]].append(folder)
            return out


def _show(
    top: str, parts: dict[str, list[tuple[DownloadedFile, int, str]]]
) -> list[Said]:
    folder = PurePosixPath(top).name
    name = clean_folder(folder)
    counted = Counter(n for part in parts.values() for n in {n for _, n, _ in part})
    # Numbered on from one part to the next, or again from 1 in each.
    through = all(times == 1 for times in counted.values())
    said_seasons = [_part(PurePosixPath(p).name) for p in parts]
    distinct = len({s[1] for s in said_seasons if s}) == len(parts)
    out = []
    for i, (path, files) in enumerate(parts.items()):
        inside = path != top
        own = said_seasons[i]
        season = 1
        if not through:
            season = own[1] if distinct and own else i + 1
        elif not inside and (m := _SEASON.search(_plain(folder))) and m[1]:
            season = int(m[1])
        for file, number, title in files:
            series = folder
            if file.season:  # a season's folder: only the number was missing
                series, season = file.series, file.season
            elif not inside and number // 100 == season and len(files) > 1:
                # "201 - Title" in the folder of season 2.
                if all(n // 100 == season for _, n, _ in files) and season > 1:
                    number -= season * 100
            out.append(
                Said(
                    _moved(file, series, season, number, title or file.title),
                    clean_folder(series).title,
                    name.year,
                    _was(file, series, season, number),
                    part=path[len(top) + 1 :].split("/")[-1] if inside else "",
                )
            )
    return out
