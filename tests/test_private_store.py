"""The private store and its terminal commands (SPEC-private-mode §3.1, §3.2, §3.8)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from sestudio import cli, private


@pytest.fixture(autouse=True)
def _dirs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_KEY_DIR", str(tmp_path / "keys"))
    private.forget()
    yield tmp_path
    private.forget()


def _bin(tmp: Path) -> Path:
    return tmp / "private.bin"


def _run(monkeypatch: pytest.MonkeyPatch, *args: str) -> int:
    monkeypatch.setattr(cli.sys, "argv", ["sestudio", "private", *args])
    with pytest.raises(SystemExit) as exc:
        cli.main()
    return int(exc.value.code or 0)


def _passwords(monkeypatch: pytest.MonkeyPatch, *answers: str) -> None:
    it = iter(answers)
    monkeypatch.setattr("getpass.getpass", lambda _prompt="": next(it))


def test_ensure_creates_store_and_key_outside_config(_dirs: Path) -> None:
    private.ensure()
    assert _bin(_dirs).exists()
    assert (_dirs / "keys" / "private.key").stat().st_mode & 0o777 == 0o600
    assert not (_dirs / "private.key").exists()
    assert private.load()["storages"] == []


def test_round_trip(_dirs: Path) -> None:
    private.ensure()
    store = private.load() | {"storages": [{"id": "a"}]}
    private.save(store)
    private.forget()
    assert private.load()["storages"] == [{"id": "a"}]


def test_fresh_and_used_stores_have_the_same_size(_dirs: Path) -> None:
    private.ensure()
    fresh = _bin(_dirs).stat().st_size
    store = private.load() | {
        "storages": [{"id": "a"}, {"id": "b"}],
        "listings": {"a": [f"episode {i}.mkv" for i in range(1000)]},
    }
    private.save(store)
    assert _bin(_dirs).stat().st_size == fresh


def test_wrong_key_fails_closed(_dirs: Path) -> None:
    private.ensure()
    (_dirs / "keys" / "private.key").write_bytes(b"\x01" * 32)
    private.forget()
    with pytest.raises(private.Unreadable):
        private.load()


def test_tampered_file_fails_closed(_dirs: Path) -> None:
    private.ensure()
    blob = bytearray(_bin(_dirs).read_bytes())
    blob[100] ^= 1
    _bin(_dirs).write_bytes(bytes(blob))
    private.forget()
    with pytest.raises(private.Unreadable):
        private.load()


def test_passphrase_verify_and_search(_dirs: Path) -> None:
    private.ensure()
    assert not private.has_passphrase()
    assert not private.verify("anything")
    assert not private.matches_search("anything")
    private.set_passphrase("  open sesame ")
    assert private.has_passphrase()
    assert private.verify("open sesame")
    assert not private.verify("Open Sesame")
    assert private.matches_search("open sesame ")
    assert not private.matches_search("open")


def test_empty_passphrase_is_refused(_dirs: Path) -> None:
    private.ensure()
    with pytest.raises(private.Invalid):
        private.set_passphrase("   ")


def test_reset_keeps_records(_dirs: Path) -> None:
    private.ensure()
    private.save(private.load() | {"storages": [{"id": "a"}], "watch": {"k": 1}})
    private.set_passphrase("one")
    private.set_passphrase("two")
    store = private.load()
    assert store["storages"] == [{"id": "a"}] and store["watch"] == {"k": 1}
    assert private.verify("two") and not private.verify("one")


def test_bump_epoch(_dirs: Path) -> None:
    private.ensure()
    assert private.sessions_epoch() == 0
    assert private.bump_epoch() == 1
    assert private.sessions_epoch() == 1


def test_nothing_private_is_readable_on_disk(_dirs: Path) -> None:
    private.ensure()
    private.save(
        private.load() | {"storages": [{"label": "SecretLabel", "path": "/hidden/zz"}]}
    )
    (_dirs / "config.json").write_text(json.dumps({"storages": []}))
    for path in (_bin(_dirs), _dirs / "config.json"):
        raw = path.read_bytes()
        assert b"SecretLabel" not in raw and b"/hidden/zz" not in raw


def test_cli_reset_sets_the_passphrase(
    _dirs: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    private.ensure()
    _passwords(monkeypatch, "hunter two", "hunter two")
    assert _run(monkeypatch, "reset") == 0
    assert private.verify("hunter two")


def test_cli_reset_mismatch_changes_nothing(
    _dirs: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    private.ensure()
    private.set_passphrase("keep")
    _passwords(monkeypatch, "a", "b")
    assert _run(monkeypatch, "reset") == 1
    assert private.verify("keep")


def test_cli_lock_all_bumps_epoch(_dirs: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    private.ensure()
    assert _run(monkeypatch, "lock-all") == 0
    assert private.sessions_epoch() == 1


def test_cli_unknown_subcommand_exits_2(monkeypatch: pytest.MonkeyPatch) -> None:
    assert _run(monkeypatch, "nope") == 2


def test_lost_key_never_replaced(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setenv("SESTUDIO_KEY_DIR", str(tmp_path / "keys"))
    private.forget()
    private.ensure()
    (tmp_path / "keys" / "private.key").unlink()
    private.forget()
    with pytest.raises(private.Unreadable):
        private.load()
    assert not (tmp_path / "keys" / "private.key").exists()
