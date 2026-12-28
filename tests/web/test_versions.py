"""Versions of one video, and the AI frames saved in a file (SPEC-improved-downloads D6, D7)."""

import json
import shutil
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from sestudio import downloaded, improve
from sestudio.web.app import create_app
from tests.test_improve import clip, machine  # noqa: F401 - an autouse fixture


@pytest.fixture()
def root(tmp_path, monkeypatch) -> Path:
    root = tmp_path / "videos"
    root.mkdir()
    (tmp_path / "config.json").write_text(json.dumps({"output_root": str(root)}))
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_DB", str(tmp_path / "library.db"))
    downloaded.invalidate()
    return root


@pytest.fixture()
def client(root) -> TestClient:
    return TestClient(create_app())


def put(root: Path, *names: str) -> None:
    for name in names:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(b"x")
    downloaded.invalidate()


def listed(client) -> dict[str, list[str]]:
    return {
        t["series"]: [f["path"].rsplit("/", 1)[-1] for f in t["files"]]
        for t in client.get("/api/downloaded").json()
    }


def test_versions_are_one_film_and_ai_frames_come_first(client, root):
    names = ["", " (30 fps AI)", " (60 fps AI)", " (60 fps AI, 720p)", " (480p)"]
    put(root, *(f"Heat{n}.mp4" for n in names))
    assert listed(client) == {
        "Heat": [
            "Heat (60 fps AI).mp4",
            "Heat (60 fps AI, 720p).mp4",
            "Heat (30 fps AI).mp4",
            "Heat.mp4",
            "Heat (480p).mp4",
        ]
    }
    [film] = client.get("/api/downloaded").json()
    assert film["is_film"]
    assert [(f["ai_fps"], f["height"]) for f in film["files"][1::2]] == [
        (60, 720),
        (0, 0),
    ]


def test_a_slowed_version_is_never_the_one_to_play_first(client, root):
    put(root, "Heat.mp4", "Heat (60 fps AI, 0.25x).mp4", "Heat (480p).mp4")
    assert listed(client) == {
        "Heat": ["Heat.mp4", "Heat (480p).mp4", "Heat (60 fps AI, 0.25x).mp4"]
    }
    [film] = client.get("/api/downloaded").json()
    assert [f["speed"] for f in film["files"]] == [1, 1, 0.25]


@pytest.mark.parametrize(
    "asked", [(60, 0, 1), (0, 720, 1), (60, 720, 0.25), (60, 0, 0.1), (0, 0, 0.5)]
)
def test_a_version_s_name_says_what_was_changed(asked):
    name = "Heat (1995)" + downloaded.version_suffix(*asked)
    assert downloaded.version_of(name) == ("Heat (1995)", *asked)


def test_an_episode_and_its_versions_share_a_number(client, root):
    base = "Show/Season 01/VF/S01E0"
    put(root, f"{base}1 - A.mp4", f"{base}1 - A (60 fps AI).mkv", f"{base}2 - B.mp4")
    season = client.get("/api/downloaded/season?series=Show&season=1").json()
    assert [(e["title"], e["filename"]) for e in season["episodes"]] == [
        ("A", "S01E01 - A.mp4"),
        ("B", "S01E02 - B.mp4"),
    ]


def test_a_size_in_a_name_is_a_version_only_beside_its_original(client, root):
    put(root, "Films/Alien (720p).mp4", "Films/Dune.mp4", "Films/Dune (720p).mp4")
    assert listed(client) == {
        "Alien (720p)": ["Alien (720p).mp4"],
        "Dune": ["Dune.mp4", "Dune (720p).mp4"],
    }


def test_versions_of_a_film_in_its_folder_are_not_a_series(client, root):
    put(root, *(f"Heat/Heat{n}.mp4" for n in ["", " (60 fps AI)", " (720p)"]))
    [film] = client.get("/api/downloaded").json()
    assert (film["is_film"], film["series"], len(film["files"])) == (True, "Heat", 3)


@pytest.fixture()
def improved(root, tmp_path) -> Path:
    """A film improved to 60, then renamed: only the mark inside says so."""
    source = clip(tmp_path / "in.mp4", seconds=1)
    out = tmp_path / "out.mp4"
    improve.make(source, out, improve.work_for(source, 60, 0), lambda done: True)
    file = root / "Renamed.mp4"
    shutil.move(out, file)
    downloaded.invalidate()
    return file


def plan(client, name: str, **asked) -> dict:
    body = {"url": f"/api/downloaded/file?path={quote(name)}", "screen": "browser"}
    return client.post("/api/media/plan", json=body | asked).json()


def test_saved_ai_frames_play_as_they_are(client, root, improved):
    for asked in ({}, {"fps": 120}, {"fps": 30}):
        found = plan(client, improved.name, **asked)
        assert (found["mode"], found["fps"], found["saved_fps"]) == ("untouched", 0, 60)
    # A TV is sent the file itself too.
    assert (
        "/downloaded/file" in plan(client, improved.name, screen="dlna", fps=120)["url"]
    )


def test_saved_ai_frames_are_offered_no_other_rate(client, root, improved):
    url = quote(f"/api/downloaded/file?path={improved.name}", safe="")
    options = client.get(f"/api/media/options?url={url}").json()
    assert options["saved_fps"] == 60 and round(options["fps"]) == 60
    assert options["frame_rates"] == options["drawable_rates"] == []
    assert (
        client.get(f"/api/downloaded/tracks?path={improved.name}").json()["ai_fps"]
        == 60
    )


def test_a_playlist_asked_at_a_rate_keeps_the_saved_frames(client, root, improved):
    url = f"/api/downloaded/hls?path={improved.name}&rung=0&fps=120"
    assert "fps=" not in client.get(url).text


def test_a_name_alone_says_nothing_of_the_frames(client, root, tmp_path):
    shutil.move(clip(tmp_path / "in.mp4", seconds=1), root / "Fake (60 fps AI).mp4")
    assert plan(client, "Fake (60 fps AI).mp4")["saved_fps"] == 0
