from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


@pytest.fixture(autouse=True)
def _no_music_analysis(monkeypatch):
    """Listings kick the background analysis; tests of other things must not run it."""
    monkeypatch.setenv("SESTUDIO_MUSIC_ANALYSIS", "0")


@pytest.fixture(autouse=True)
def _no_genre_model(monkeypatch):
    """The genre model downloads ~18 MB and a runtime; no test may trigger that."""
    monkeypatch.setenv("SESTUDIO_MUSIC_GENRE_MODEL", "0")


@pytest.fixture(autouse=True)
def _no_warp(monkeypatch):
    """The WARP tunnel registers a device and downloads wireproxy; no test may."""
    monkeypatch.setattr("sestudio.warp.proxy_url", lambda: None)


@pytest.fixture(autouse=True)
def _awake_disk(monkeypatch):
    """A listing waits for its walk: a test that adds a file and lists must see it,
    however busy the machine. `test_listing.py` tests the short wait itself."""
    monkeypatch.setattr("sestudio.storage.GRACE", 10.0)
    monkeypatch.setattr("sestudio.storage.FIRST_WAIT", 20.0)
