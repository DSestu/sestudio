from __future__ import annotations

from fastapi import FastAPI
from fastapi.responses import JSONResponse, Response
from fastapi.testclient import TestClient

from sestudio.web.app import _GZipText, create_app

BIG = {"rows": ["abcdefgh" * 10] * 50}  # well over 1 KB, very compressible


def _client() -> TestClient:
    app = FastAPI()
    app.add_middleware(_GZipText)

    @app.get("/json")
    def big_json():
        return BIG

    @app.get("/small")
    def small_json():
        return {"a": 1}

    @app.get("/video")
    def video():
        return Response(b"\0" * 5000, media_type="video/mp4")

    @app.get("/range")
    def ranged():
        return Response(
            b"x" * 5000,
            status_code=206,
            media_type="application/json",
            headers={"Content-Range": "bytes 0-4999/9999"},
        )

    @app.get("/error")
    def error():
        return JSONResponse(BIG, status_code=500)

    return TestClient(app)


def test_big_json_is_gzipped():
    r = _client().get("/json")
    assert r.headers["content-encoding"] == "gzip"
    assert r.json() == BIG


def test_small_json_is_left_alone():
    assert "content-encoding" not in _client().get("/small").headers


def test_media_is_never_compressed():
    r = _client().get("/video")
    assert "content-encoding" not in r.headers
    assert r.content == b"\0" * 5000


def test_a_ranged_response_is_untouched():
    r = _client().get("/range")
    assert r.status_code == 206
    assert "content-encoding" not in r.headers
    assert r.headers["content-range"] == "bytes 0-4999/9999"
    assert r.content == b"x" * 5000


def test_no_gzip_without_the_header():
    r = _client().get("/json", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in r.headers


def test_text_error_bodies_still_compress():
    assert _client().get("/error").headers["content-encoding"] == "gzip"


def test_the_app_installs_it():
    assert any(m.cls is _GZipText for m in create_app().user_middleware)
