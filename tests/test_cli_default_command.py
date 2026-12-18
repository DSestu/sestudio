"""The bare `sestudio` entrypoint runs the web server; `-h` shows its options."""

from __future__ import annotations

import inspect
from types import SimpleNamespace
from unittest.mock import patch

from sestudio import cli


def test_serve_is_the_entrypoint() -> None:
    """`main` hands the serve function straight to Fire, so bare `sestudio` serves
    and `sestudio -h` documents serve's own options."""
    with (
        patch("sestudio.cli.Fire") as mock_fire,
        patch.object(cli.sys, "argv", ["sestudio"]),
    ):
        cli.main()
    mock_fire.assert_called_once()
    assert mock_fire.call_args.args[0] is cli.serve


def test_dash_h_is_normalised_to_help() -> None:
    """`-h` collides with Fire's flag abbreviations, so main rewrites it to --help."""
    with (
        patch("sestudio.cli.Fire") as mock_fire,
        patch.object(cli.sys, "argv", ["sestudio", "-h"]),
    ):
        cli.main()
    assert mock_fire.call_args.kwargs["command"] == ["--help"]


def test_leading_serve_token_is_stripped() -> None:
    """`sestudio serve ...` stays backward-compatible: the leading `serve` is
    dropped so its flags bind correctly (not swallowed into a positional)."""
    with (
        patch("sestudio.cli.Fire") as mock_fire,
        patch.object(cli.sys, "argv", ["sestudio", "serve", "--http-port", "8081"]),
    ):
        cli.main()
    assert mock_fire.call_args.kwargs["command"] == ["--http-port", "8081"]


def test_serve_exposes_symmetric_http_and_https_ports() -> None:
    params = inspect.signature(cli.serve).parameters
    assert "http_port" in params
    assert "https_port" in params
    # The old ambiguous --port is gone in favour of the explicit --https-port.
    assert "port" not in params


def test_download_command_removed() -> None:
    """The CLI no longer exposes a `download` command or the old command group."""
    assert not hasattr(cli, "Entrypoint")
    assert not hasattr(cli, "default_argv")


def test_browser_opens_once_every_server_listens(monkeypatch) -> None:
    """The HTTP server listening is not enough: the page waits for HTTPS too,
    then opens on the LAN address when other devices can reach it."""

    class Server:
        def __init__(self, started: bool) -> None:
            self.started = started

    http, https = Server(True), Server(False)
    app = SimpleNamespace(state=SimpleNamespace(servers=[http, https], lan=None))
    monkeypatch.setattr(
        cli.lan,
        "state",
        lambda *a: {"ip": "lan", "url": "https://lan:8443", "problem": None},
    )
    with patch("sestudio.cli.webbrowser.open") as mock_open:
        waiter = cli.threading.Thread(
            target=cli._when_ready,
            args=(app, "https", 8443, 8080),
            kwargs={"on_lan": True, "browser": True},
        )
        waiter.start()
        waiter.join(0.3)
        mock_open.assert_not_called()
        https.started = True
        waiter.join(2)
    mock_open.assert_called_once_with("https://lan:8443")


def test_blocked_from_other_devices_the_browser_opens_on_this_machine(
    monkeypatch,
) -> None:
    server = SimpleNamespace(started=True)
    app = SimpleNamespace(state=SimpleNamespace(servers=[server], lan=None))
    monkeypatch.setattr(
        cli.lan,
        "state",
        lambda *a: {
            "ip": "lan",
            "url": "https://lan:8443",
            "problem": "firewall",
            "program": "py",
        },
    )
    with patch("sestudio.cli.webbrowser.open") as mock_open:
        cli._when_ready(app, "https", 8443, 8080, on_lan=True, browser=True)
    mock_open.assert_called_once_with("https://localhost:8443")
    assert app.state.lan["problem"] == "firewall"


def test_no_http_still_relays_over_plain_http_on_loopback_only(monkeypatch) -> None:
    """ffmpeg refuses the self-signed cert, so with --no-http the relay is a plain
    HTTP listener on 127.0.0.1, which other devices cannot reach."""
    from sestudio import remotefs, tls
    from sestudio.web import app as web_app

    app = SimpleNamespace(state=SimpleNamespace())
    started: list = []

    class Server:
        def __init__(self, config) -> None:
            self.config = config

        def run(self) -> None:
            started.append(self.config)

    monkeypatch.setattr(web_app, "create_app", lambda **kw: app)
    monkeypatch.setattr(tls, "ensure_cert", lambda: ("cert", "key"))
    monkeypatch.setattr(cli, "_watch_network", lambda *a, **kw: None)
    monkeypatch.setattr(remotefs, "RELAY", remotefs.RELAY)
    monkeypatch.setattr("uvicorn.Server", Server)
    cli.serve(no_http=True, no_resolve=True)

    port = app.state.local_http_port
    assert app.state.http_port is None  # cast media still go over HTTPS
    assert remotefs.RELAY == f"http://127.0.0.1:{port}"
    loopback = app.state.servers[-1].config
    assert (loopback.host, loopback.port, loopback.ssl_certfile) == (
        "127.0.0.1",
        port,
        None,
    )
