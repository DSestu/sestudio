import asyncio
from unittest.mock import patch

from async_upnp_client.aiohttp import AiohttpRequester
from async_upnp_client.const import HttpRequest, HttpResponse

from sestudio.dlna import _LenientRequester


def test_bare_ampersand_in_echoed_uri_is_escaped():
    body = "<CurrentURI>http://h/api/stream/tv?token=1&live=dlna</CurrentURI>&amp;&#38;"

    async def raw(self, request):
        return HttpResponse(200, {}, body)

    with patch.object(AiohttpRequester, "async_http_request", raw):
        out = asyncio.run(
            _LenientRequester().async_http_request(
                HttpRequest("POST", "http://h", {}, "")
            )
        )
    assert out.body == (
        "<CurrentURI>http://h/api/stream/tv?token=1&amp;live=dlna</CurrentURI>&amp;&#38;"
    )
