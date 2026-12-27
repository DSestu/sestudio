"""The computer stays awake while another device plays from it."""

from __future__ import annotations

import contextlib
import time

import pytest
from fastapi import FastAPI
from fastapi.responses import Response
from fastapi.testclient import TestClient

from sestudio import awake


@pytest.mark.parametrize(
    ("device", "kind", "kept"),
    [
        ("192.168.1.138", "video/mp2t", True),
        ("192.168.1.138", "application/vnd.apple.mpegurl", True),
        ("192.168.1.138", "application/json", False),
        ("127.0.0.1", "video/mp2t", False),
    ],
)
def test_only_media_sent_to_another_device_keeps_it_awake(
    monkeypatch, device, kind, kept
):
    held = []

    @contextlib.contextmanager
    def keep():
        held.append("on")
        yield
        held.append("off")

    monkeypatch.setattr(awake, "_kept_awake", keep)
    monkeypatch.setattr(awake, "LINGER", 0.0)
    monkeypatch.setattr(awake, "_CHECK", 0.01)
    app = FastAPI()
    app.add_middleware(awake.AwakeWhilePlaying)
    app.get("/")(lambda: Response(b"x", media_type=kind))

    assert TestClient(app, client=(device, 1)).get("/").content == b"x"

    until = time.monotonic() + 5
    while awake._holder is not None and time.monotonic() < until:
        time.sleep(0.01)
    assert held == (["on", "off"] if kept else [])
