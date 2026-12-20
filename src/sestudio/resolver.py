from __future__ import annotations

import logging
import urllib.parse

from bs4 import BeautifulSoup

from sestudio.http_client import new_client

logger = logging.getLogger(__name__)

FSTREAM_ENTRYPOINT = "https://fstream.top"


def live_domain_candidates() -> list[str]:
    """Every outside origin fstream.top links, in page order.

    The landing page links the live domain among others (a browser, an IPTV
    site): the caller proves which one is the site.
    """
    logger.debug("Resolving live domain from %s", FSTREAM_ENTRYPOINT)
    with new_client(timeout=10) as client:
        resp = client.get(FSTREAM_ENTRYPOINT)
        resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "html.parser")
    origins: list[str] = []
    for link in soup.find_all("a", href=True):
        parsed = urllib.parse.urlparse(str(link["href"]))
        if parsed.scheme != "https" or "fstream" in parsed.netloc:
            continue
        origin = f"{parsed.scheme}://{parsed.netloc}"
        if origin not in origins:
            origins.append(origin)
    return origins or [str(resp.url).rstrip("/")]


def resolve_live_domain() -> str:
    """The most likely live domain: the first outside link on fstream.top."""
    live = live_domain_candidates()[0]
    logger.debug("Resolved live domain: %s", live)
    return live
