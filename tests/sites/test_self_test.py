"""The search check Health runs on every site (ContentSite.self_test)."""

from __future__ import annotations

import pytest

from sestudio.sites.base import SiteError
from sestudio.sites.uniquestream import UniqueStreamSite


@pytest.mark.parametrize(
    ("answer", "fault"),
    [
        (["a card"], None),
        ([], "search finds nothing for 'star'"),
        (SiteError("timed out"), "timed out"),
    ],
)
def test_self_test_reports_a_broken_search(monkeypatch, answer, fault):
    def search(query):
        if isinstance(answer, Exception):
            raise answer
        return answer

    site = UniqueStreamSite()
    monkeypatch.setattr(site, "search", search)
    assert site.self_test() == fault
    site.searchable = False
    assert site.self_test() is None
