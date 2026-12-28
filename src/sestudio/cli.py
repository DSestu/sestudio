from __future__ import annotations

import logging
import os
import socket
import sys
import threading
import time
import webbrowser

from fire import Fire
from rich.console import Console

from sestudio import lan, wireproxy
from sestudio.logging_config import setup_logging
from sestudio.resolver import resolve_live_domain
from sestudio.restart import RESTARTED, onto_pinned_python

console = Console()
logger = logging.getLogger(__name__)


def serve(
    host: str = "0.0.0.0",
    http_port: int = 8080,
    https_port: int = 8443,
    no_resolve: bool = False,
    verbose: bool = False,
    no_http: bool = False,
    no_https: bool = False,
) -> None:
    """Start the sestudio web UI as two full servers: plain HTTP and HTTPS.

    This is the default command: `sestudio` starts the web UI, and `sestudio -h`
    lists these options.

    By default both run on the same app — plain HTTP on --http-port and HTTPS
    (self-signed cert, covering the LAN IPs) on --https-port — so a client/renderer
    can use whichever it needs: DLNA and cast media fetch over HTTP, while
    Chromecast/AirPlay require the HTTPS site (trust the cert once; see README).
    Disable either side with --no-http or --no-https.
    """
    onto_pinned_python()
    setup_logging(verbose)
    if sys.platform == "win32":
        import msvcrt

        # An ffmpeg that cannot start, out of memory, fails like any other. Windows
        # would hold it open behind a message until somebody clicks OK.
        msvcrt.SetErrorMode(msvcrt.SEM_FAILCRITICALERRORS)

    import uvicorn

    from sestudio.web.app import create_app

    live_domain: str | None = None
    if not no_resolve:
        try:
            live_domain = resolve_live_domain()
            logger.debug("Resolved live domain: %s", live_domain)
        except Exception as exc:
            logger.warning(
                "Domain resolution failed (%s); FStream keeps looking for it", exc
            )

    app = create_app(live_domain=live_domain)
    shown = _display_host(host)

    # Both servers share one app so a proxy token minted on either site is
    # valid on the other. Cast media URLs prefer plain HTTP (renderers can't
    # use the self-signed cert), so point app.state.http_port at the HTTP one —
    # and leave it None when there is no HTTP server, so cast media falls back
    # to HTTPS rather than to an http:// URL on a TLS port that nothing can read.
    servers: list[tuple[str, uvicorn.Config]] = []
    app.state.http_port = None
    app.state.https_port = None
    if not no_http:
        servers.append(("http", uvicorn.Config(app, host=host, port=http_port)))
        app.state.http_port = http_port
    if not no_https:
        from sestudio.tls import ensure_cert

        cert_path, key_path = ensure_cert()
        cert_files = (cert_path, key_path)
        servers.append(
            (
                "https",
                uvicorn.Config(
                    app,
                    host=host,
                    port=https_port,
                    ssl_certfile=str(cert_path),
                    ssl_keyfile=str(key_path),
                ),
            )
        )
        app.state.https_port = https_port

    if not servers:
        console.print("[red]Nothing to serve: --no-http and --no-https both set[/red]")
        sys.exit(1)

    for scheme, _cfg in servers:
        p = http_port if scheme == "http" else https_port
        console.print(
            f"[bold green]sestudio web UI[/bold green] → {scheme}://{shown}:{p}"
        )
    if not no_https:
        console.print(
            "[dim]HTTPS uses a self-signed cert — trust it on the casting device "
            "(see README). DLNA/plain browsing can use the HTTP site.[/dim]"
        )
    if sys.platform == "win32":
        console.print(
            "[dim]Phones or TVs can't open it? Let Python through the firewall: Windows "
            "Security → Firewall & network protection → Allow an app through firewall.[/dim]"
        )
    else:
        console.print(
            f"[dim]Phones or TVs can't open it? Open ports {http_port} and "
            f"{https_port} in this machine's firewall.[/dim]"
        )

    # ffmpeg and yt-dlp read this server's own URLs (the relay of SPEC-storage §9.1,
    # the stream proxy) over plain HTTP: they refuse the self-signed cert. With
    # --no-http that is a listener on loopback only, out of reach of other devices.
    from sestudio import remotefs

    app.state.local_http_port = http_port if not no_http else _free_port()
    if no_http:
        servers.append(
            ("loopback", uvicorn.Config(app, host="127.0.0.1", port=app.state.local_http_port))
        )  # fmt: skip
    remotefs.RELAY = f"http://127.0.0.1:{app.state.local_http_port}"

    # Run all but the last server in daemon threads; the last runs in the main
    # thread so Ctrl-C (its signal handlers) stops the whole process. Kept on
    # the app, so a restart from the settings page can stop them.
    app.state.servers = [uvicorn.Server(cfg) for _scheme, cfg in servers]
    # Where other devices reach it, kept up to date as the network changes; and
    # run from a terminal, the web UI in the browser once it is ready.
    scheme, port = ("http", http_port) if no_https else ("https", https_port)
    app.state.lan = None
    # The modal's "Check again" (see /api/server/lan) runs the same check.
    app.state.lan_check = lambda: lan.state(scheme, port, app.state.http_port)
    threading.Thread(
        target=_watch_network,
        args=(
            app,
            scheme,
            port,
            app.state.http_port,
            cert_files if not no_https else None,
        ),
        kwargs={
            "on_lan": host in ("0.0.0.0", "::"),
            "browser": sys.stdout.isatty() and not os.environ.get(RESTARTED),
        },
        daemon=True,
    ).start()
    for bg in app.state.servers[:-1]:
        bg.install_signal_handlers = lambda: None
        threading.Thread(target=bg.run, daemon=True).start()
    app.state.servers[-1].run()
    if getattr(app.state, "restarting", False):
        # Replaced (see the settings page's restart): out at once, rather than
        # wait on the threads still finishing segments nobody will watch.
        wireproxy.stop()
        os._exit(0)


def _free_port() -> int:
    """A port free on loopback now (the OS picks it)."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _when_ready(
    app, scheme: str, port: int, http_port: int | None, *, on_lan: bool, browser: bool
) -> None:
    """Once every server listens (they start one after the other, and a page
    opened early is a blank one): checks the LAN address, says what is in the
    way, and opens the browser there, or on this machine when other devices
    can't reach it."""
    while not all(server.started for server in app.state.servers):
        time.sleep(0.1)
    if on_lan:
        app.state.lan = lan.state(scheme, port, http_port)
        _report(app.state.lan, port)
        url = app.state.lan["url"] if app.state.lan["problem"] is None else None
    else:
        url = None
    if browser:
        webbrowser.open(url or f"{scheme}://localhost:{port}")


def _report(state: dict, port: int) -> None:
    """Tells the terminal why phones and TVs can't reach the server, if they can't."""
    why = {
        "firewall": f"Windows Firewall blocks other devices on this "
        f"{state.get('network', '')} network. Allow this Python through it for "
        f"{state.get('network', 'this')} networks: {state.get('program')}",
        "unreachable": f"{state.get('ip')}:{port} does not answer, even from here.",
        "offline": "This machine is on no network.",
    }.get(state["problem"])
    if why:
        console.print(
            f"[yellow]Phones and TVs can't reach sestudio, so casting won't work. "
            f"{why}[/yellow]"
        )


def _watch_network(
    app,
    scheme: str,
    port: int,
    http_port: int | None,
    cert_files: tuple | None,
    *,
    on_lan: bool,
    browser: bool,
    interval: float = 5.0,
) -> None:
    """Startup (see :func:`_when_ready`), then follows the machine onto other
    networks: a new LAN address gets a cert covering it, loaded into the
    running HTTPS server, and a fresh /api/server/lan answer."""
    _when_ready(app, scheme, port, http_port, on_lan=on_lan, browser=browser)
    if not on_lan:
        return
    while True:
        time.sleep(interval)
        if lan.primary_ip() == app.state.lan["ip"]:
            continue
        if cert_files:
            from sestudio.tls import ensure_cert

            ensure_cert()
            for server in app.state.servers:
                if server.config.ssl is not None:
                    server.config.ssl.load_cert_chain(*map(str, cert_files))
        app.state.lan = lan.state(scheme, port, http_port)
        console.print(
            f"[bold green]Network changed[/bold green] → {app.state.lan['url'] or 'offline'}"
        )
        _report(app.state.lan, port)


def _display_host(host: str) -> str:
    """A clickable host for the printed URL: a LAN IP when bound to all interfaces."""
    if host not in ("0.0.0.0", "::"):
        return host
    return lan.primary_ip() or "localhost"


def _private(args: list[str]) -> int:
    """``sestudio private reset|lock-all`` (SPEC-private-mode §3.8): no server needed."""
    from getpass import getpass

    from sestudio import private

    private.ensure()
    if args == ["reset"]:
        first = getpass("New passphrase: ")
        if getpass("Again: ") != first or not private.normalise(first):
            print(
                "The two passphrases differ or are empty. Nothing changed.",
                file=sys.stderr,
            )
            return 1
        private.set_passphrase(first)
        print("Passphrase changed. Private storages and history are unchanged.")
        return 0
    if args == ["lock-all"]:
        private.bump_epoch()
        print("Every private session is locked.")
        return 0
    print("usage: sestudio private reset | lock-all", file=sys.stderr)
    return 2


def main() -> None:
    argv = sys.argv[1:]
    if argv[:1] == ["private"]:
        sys.exit(_private(argv[1:]))
    # `serve` is the default (and only) command. Accept a leading `serve` token
    # as an optional, backward-compatible alias so `sestudio serve ...` and the
    # bare `sestudio` behave identically; otherwise Fire would bind the literal
    # "serve" to a positional flag (e.g. https_port="serve").
    if argv and argv[0] == "serve":
        argv = argv[1:]
    # Fire treats a bare `-h` as an ambiguous abbreviation of the h-prefixed
    # flags (host/http_port/https_port) rather than "help", so normalise it to
    # the unambiguous `--help`.
    argv = ["--help" if arg == "-h" else arg for arg in argv]
    Fire(serve, command=argv)
