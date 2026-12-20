from pytest_httpx import HTTPXMock

from sestudio.resolver import FSTREAM_ENTRYPOINT, live_domain_candidates

LANDING = """
<a href="https://fs11.site">Installer</a>
<a href="https://fs11.site/premium.php">Premium</a>
<a href="https://fstream.top/contact">Contact</a>
<a href="http://plain.example">no TLS</a>
<a href="/">home</a>
<a href="https://brave.com/fr/">Brave</a>
"""


def test_candidates_are_the_outside_https_origins_in_page_order(
    httpx_mock: HTTPXMock,
):
    httpx_mock.add_response(url=FSTREAM_ENTRYPOINT, text=LANDING)

    assert live_domain_candidates() == ["https://fs11.site", "https://brave.com"]


def test_a_landing_page_without_links_falls_back_to_where_it_redirected(
    httpx_mock: HTTPXMock,
):
    httpx_mock.add_response(url=FSTREAM_ENTRYPOINT, text="<p>moved</p>")

    assert live_domain_candidates() == [FSTREAM_ENTRYPOINT]
