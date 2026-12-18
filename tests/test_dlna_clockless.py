import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from async_upnp_client.profiles.dlna import TransportState

from sestudio.web.routes import cast

URI = "http://192.168.0.45:8080/api/stream/tv?token=abc&live=dlna"
DIDL = '<DIDL-Lite><item><res duration="2:35:25.000">x</res></item></DIDL-Lite>'


def _freebox(state=TransportState.PLAYING):
    return SimpleNamespace(
        av_transport_uri=URI,
        media_duration=None,
        media_title="Dune (2021)",
        transport_state=state,
        device=SimpleNamespace(device_url="http://192.168.0.39:54243/device.xml"),
        _state_variable=lambda svc, name: SimpleNamespace(value=DIDL),
    )


def test_adopted_clockless_cast_gets_the_length_it_was_sent_with():
    state = SimpleNamespace()
    pos, duration = cast._server_clock(state, _freebox())
    assert (pos, duration) == (0.0, 9325.0)


def test_clock_runs_while_playing_and_freezes_while_paused():
    state = SimpleNamespace(dlna_clock={"pos": 100.0, "at": 0.0, "duration": 9325.0})
    with patch.object(cast.time, "monotonic", return_value=10.0):
        assert cast._server_clock(state, _freebox())[0] == 110.0
    with patch.object(cast.time, "monotonic", return_value=50.0):
        paused = _freebox(TransportState.PAUSED_PLAYBACK)
        assert cast._server_clock(state, paused)[0] == 110.0


def test_a_renderer_with_its_own_clock_is_left_alone():
    dmr = _freebox()
    dmr.media_duration = 600
    assert cast._server_clock(SimpleNamespace(), dmr) is None


def test_seek_on_clockless_tv_resends_the_stream_from_there():
    dmr = _freebox()
    app_state = SimpleNamespace(dlna_dmr=dmr, dlna_title="Dune (2021)", dlna_clock=None)
    request = SimpleNamespace(app=SimpleNamespace(state=app_state))
    play = AsyncMock(return_value="new-dmr")
    with patch.object(cast.dlna, "play_on_renderer", play):
        asyncio.run(cast.dlna_seek(cast.DlnaSeekRequest(seconds=3600), request))
    url = play.call_args.args[1]
    assert "start=3600.000" in url and "live=dlna" in url and "token=abc" in url
    assert app_state.dlna_dmr == "new-dmr"
