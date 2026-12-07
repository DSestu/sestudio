import httpx
import pytest
from pytest_httpx import HTTPXMock

from sestudio.providers.base import ProviderError
from sestudio.providers.luluvid import LuluvidProvider

M3U8 = "https://cdn.example/hls2/03/03403/x_h/master.m3u8?t=tok"
PACKED = (
    "<script>eval(function(p,a,c,k,e,d){}("
    f"'sources:[{{file:\"{M3U8}\"}}]',10,10,''.split('|')))</script>"
)


def test_luluvid_fetches_from_the_links_own_host_first(httpx_mock: HTTPXMock):
    """A rotated alias keeps working with no code change: its own host is tried first."""
    httpx_mock.add_response(url="https://newalias.example/e/abc123", text=PACKED)
    src = LuluvidProvider().get_stream_url("https://newalias.example/e/abc123")
    assert src.url == M3U8
    assert src.provider == "luluvid"


def test_luluvid_falls_back_to_canonical_hosts_when_alias_is_dead(
    httpx_mock: HTTPXMock,
):
    httpx_mock.add_exception(
        httpx.ConnectError("Name or service not known"),
        url="https://vidhsareup.io/e/abc123",
    )
    httpx_mock.add_response(url="https://lulustream.com/e/abc123", text=PACKED)
    src = LuluvidProvider().get_stream_url("https://vidhsareup.io/embed-abc123.html")
    assert src.url == M3U8


def test_luluvid_deleted_file_is_reported_as_such(httpx_mock: HTTPXMock):
    httpx_mock.add_response(
        url="https://lplaygo.com/e/gone",
        text="File is no longer available as it expired or has been deleted.",
    )
    with pytest.raises(ProviderError, match="expired or deleted"):
        LuluvidProvider().get_stream_url("https://lplaygo.com/e/gone")
