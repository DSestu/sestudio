from __future__ import annotations

import asyncio
import threading
import time

import pytest
from fastapi.testclient import TestClient

from sestudio import availability
from sestudio.models import SeasonCard
from sestudio.sites.base import SiteBusy
from sestudio.web.app import create_app


class FakeSite:
    searchable = True
    checks_a_minute: int | None = None

    def __init__(self, id_: str, *cards: SeasonCard):
        self.id = id_
        self.display_name = id_.title()
        self.cards = cards
        self.asked = 0

    def search(self, q: str) -> list[SeasonCard]:
        self.asked += 1
        return list(self.cards)

    def lookup(self, title: str) -> list[SeasonCard]:
        return self.search(title)


def _card(name: str, year: int = 0, is_film: bool = True) -> SeasonCard:
    return SeasonCard("1", name, name, 0, "", "https://x", is_film=is_film, year=year)


@pytest.fixture()
def sites(monkeypatch):
    monkeypatch.setattr(availability, "_answers", {})
    monkeypatch.setattr(availability, "_silent_until", {})
    monkeypatch.setattr(availability, "_turns", {})
    monkeypatch.setattr(availability, "_next_at", {})
    monkeypatch.setattr(availability, "_asked", {})
    monkeypatch.setattr(availability, "_SPACING_S", 0.0)
    app = create_app(live_domain="https://fs03.lol")
    app.state.sites.clear()

    def use(*fakes: FakeSite) -> TestClient:
        app.state.sites.update({s.id: s for s in fakes})
        return TestClient(app)

    return use


def _ids(rows: list[dict]) -> list[str]:
    return [r["id"] for r in rows]


@pytest.mark.parametrize(
    ("card", "found"),
    [
        (_card("DUNE", 2021), True),
        (_card("Dune", 2022), True),
        (_card("Dune", 1984), False),
        (_card("Dune", 0), True),
        # Without a year, only the kind tells a film from a series.
        (_card("Dune", 0, is_film=False), False),
        (_card("Dune", 2021, is_film=False), True),
        (_card("Dune : Prophecy", 2021), False),
    ],
)
def test_a_site_lists_a_title_by_name_and_year(sites, card, found):
    client = sites(FakeSite("one", card))
    data = client.get("/api/sources/check?title=Dune&year=2021&film=true").json()
    assert data == {
        "found": [{"id": "one", "name": "One"}] if found else [],
        "silent": [],
        "waiting": [],
        "checked": 1,
    }


def test_answers_are_reused_until_they_expire(sites, monkeypatch):
    has, hasnt = FakeSite("has", _card("Dune")), FakeSite("hasnt")
    client = sites(has, hasnt)
    now = time.monotonic()
    monkeypatch.setattr(availability, "monotonic", lambda: now)
    for after, asked in (
        (0, (1, 1)),
        (3600, (1, 1)),
        (7 * 3600, (1, 2)),
        (25 * 3600, (2, 3)),
    ):
        now_ = now + after
        monkeypatch.setattr(availability, "monotonic", lambda: now_)
        client.get("/api/sources/check?title=Dune&year=2021")
        assert (has.asked, hasnt.asked) == asked, after


def test_a_site_that_hangs_is_named_and_left_out(sites, monkeypatch):
    monkeypatch.setattr(availability, "SITE_TIMEOUT_S", 0.1)
    release = threading.Event()

    class Hangs(FakeSite):
        def search(self, q):
            super().search(q)
            release.wait(5)
            return []

    class Fails(FakeSite):
        def search(self, q):
            super().search(q)
            raise RuntimeError("down")

    sites()
    slow, broken = Hangs("slow"), Fails("broken")
    asked = [FakeSite("has", _card("Dune"), _card("Heat")), slow, broken]

    async def both():
        for title in ("Dune", "Heat"):
            start = time.perf_counter()
            data = await availability.check(asked, title, 0, True)
            assert time.perf_counter() - start < 1
            assert _ids(data["found"]) == ["has"]
            assert _ids(data["silent"]) == ["slow", "broken"]
        # The second title didn't wait for either.
        assert (slow.asked, broken.asked) == (1, 1)
        release.set()  # or closing the loop waits for it

    asyncio.run(both())


def _clock(monkeypatch, client):
    """Ask about *title* so many seconds after the start."""
    start = time.monotonic()

    def ask(after: float, title: str) -> dict:
        monkeypatch.setattr(availability, "monotonic", lambda: start + after)
        return client.get(f"/api/sources/check?title={title}").json()

    return ask


def test_a_site_that_refuses_for_now_is_left_alone_as_long_as_it_says(
    sites, monkeypatch
):
    class BusyOnce(FakeSite):
        def search(self, q):
            super().search(q)
            if self.asked == 1:
                raise SiteBusy("429", wait=60)
            return list(self.cards)

    site, other = BusyOnce("busy", _card("Dune")), FakeSite("other", _card("Dune"))
    ask = _clock(monkeypatch, sites(site, other))
    for after, asked in ((0, 1), (59, 1)):
        data = ask(after, "Dune")
        assert _ids(data["waiting"]) == ["busy"], after
        assert (_ids(data["found"]), data["silent"]) == (["other"], [])
        assert site.asked == asked, after
    assert _ids(ask(61, "Dune")["found"]) == ["busy", "other"]


def test_a_site_is_asked_no_more_titles_a_minute_than_it_allows(sites, monkeypatch):
    site = FakeSite("one")
    site.checks_a_minute = 2
    ask = _clock(monkeypatch, sites(site))
    waited = [
        bool(ask(after, title)["waiting"])
        for after, title in (
            (0, "A"),
            (10, "B"),
            (20, "C"),
            (59, "C"),
            (61, "C"),
            (62, "D"),
            (62, "A"),  # known already: no question
            (71, "D"),
        )
    ]
    assert waited == [False, False, True, True, False, True, False, False]
    assert site.asked == 4


def test_a_site_is_asked_one_title_at_a_time_and_apart(sites, monkeypatch):
    monkeypatch.setattr(availability, "_SPACING_S", 0.1)
    starts: list[float] = []

    class Counts(FakeSite):
        def search(self, q):
            starts.append(time.perf_counter())
            return []

    sites()
    site = Counts("one")

    async def screenful():
        await asyncio.gather(
            *(availability.check([site], f"T{i}", 0, True) for i in range(4))
        )

    asyncio.run(screenful())
    assert len(starts) == 4
    assert all(b - a > 0.09 for a, b in zip(starts, starts[1:]))


def test_disabled_and_unsearchable_sites_are_not_asked(sites, monkeypatch):
    off, links = FakeSite("off", _card("Dune")), FakeSite("links", _card("Dune"))
    links.searchable = False
    client = sites(off, links)
    monkeypatch.setattr(
        "sestudio.web.routes.search.load_config",
        lambda: type("Cfg", (), {"disabled_sites": ["off"]})(),
    )
    assert client.get("/api/sources/check?title=Dune").json()["checked"] == 0
    assert (off.asked, links.asked) == (0, 0)
