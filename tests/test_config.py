from __future__ import annotations

import dataclasses
import json
import os
import subprocess
import sys
import threading
import time

import pytest

from sestudio import config as config_module
from sestudio.config import AppConfig, load_config, save_config, tmdb_key, update_config


def test_defaults_when_missing(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    cfg = load_config()
    assert cfg.output_root == "."
    assert cfg.lang == "vf"


def test_round_trip(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    save_config(AppConfig(output_root="/tmp/dl", lang="vostfr"))
    cfg = load_config()
    assert cfg.output_root == "/tmp/dl"
    assert cfg.lang == "vostfr"


def test_partial_config(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    (tmp_path / "config.json").write_text('{"lang": "vostfr"}')
    cfg = load_config()
    assert cfg.lang == "vostfr"
    assert cfg.output_root == "."


def test_tmdb_group_round_trip(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    assert load_config().tmdb_group is True
    save_config(AppConfig(tmdb_group=False))
    assert load_config().tmdb_group is False


def test_an_old_tmdb_merge_off_no_longer_turns_grouping_off(tmp_path, monkeypatch):
    path = tmp_path / "config.json"
    monkeypatch.setenv("SESTUDIO_CONFIG", str(path))
    path.write_text(json.dumps({"tmdb_merge": False}), encoding="utf-8")

    assert load_config().tmdb_group is True


def test_tmdb_posters_round_trip(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    # On by default, and a stored false survives the round trip rather than
    # being read back as the default.
    assert load_config().tmdb_posters is True
    save_config(AppConfig(tmdb_posters=False))
    assert load_config().tmdb_posters is False


def test_corrupt_config_returns_defaults(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    (tmp_path / "config.json").write_text("not json")
    cfg = load_config()
    # defaults, plus the `local` storage every config carries (SPEC-storage)
    assert [s["id"] for s in cfg.storages] == ["local"]
    assert dataclasses.replace(cfg, storages=[]) == AppConfig()


def test_tmdb_key_precedence(tmp_path, monkeypatch):
    """Env beats saved config, which beats the key baked into release wheels."""
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setattr(config_module, "_DEFAULT_TMDB_API_KEY", "baked-in")

    monkeypatch.delenv("TMDB_API_KEY", raising=False)
    assert tmdb_key() == "baked-in"

    save_config(AppConfig(tmdb_api_key="from-config"))
    assert tmdb_key() == "from-config"

    monkeypatch.setenv("TMDB_API_KEY", "from-env")
    assert tmdb_key() == "from-env"


def test_tmdb_key_empty_without_a_baked_in_default(tmp_path, monkeypatch):
    """Local builds ship no default, so the feature stays opt-in there."""
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    monkeypatch.setattr(config_module, "_DEFAULT_TMDB_API_KEY", "")
    monkeypatch.delenv("TMDB_API_KEY", raising=False)
    assert tmdb_key() == ""


def test_source_build_takes_the_default_key_from_the_android_app(tmp_path):
    """A server built from main (the Android nightly) has no baked-in module:
    the app hands it the release key through the environment instead."""
    env = {k: v for k, v in os.environ.items() if k not in ("TMDB_API_KEY",)} | {
        "SESTUDIO_CONFIG": str(tmp_path / "config.json"),
        "SESTUDIO_DEFAULT_TMDB_API_KEY": "from-apk",
    }
    out = subprocess.run(
        [
            sys.executable,
            "-c",
            "from sestudio.config import tmdb_key; print(tmdb_key())",
        ],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert out.stdout.strip() == "from-apk"


def test_corrupt_config_is_set_aside_and_not_overwritten(tmp_path, monkeypatch):
    path = tmp_path / "config.json"
    monkeypatch.setenv("SESTUDIO_CONFIG", str(path))
    path.write_text('{"storages": [{"id": "nas", "kind": "ftp"', encoding="utf-8")
    load_config()
    assert len(list(tmp_path.glob("config.json.bad-*"))) == 1
    with pytest.raises(RuntimeError):
        save_config(AppConfig(lang="vostfr"))
    assert path.read_text(encoding="utf-8").startswith('{"storages"')


def test_a_bad_field_in_valid_json_is_not_overwritten(tmp_path, monkeypatch):
    path = tmp_path / "config.json"
    monkeypatch.setenv("SESTUDIO_CONFIG", str(path))
    path.write_text('{"lang": "vo", "station_fps": "x"}', encoding="utf-8")
    load_config()
    with pytest.raises(RuntimeError):
        save_config(AppConfig(lang="vostfr"))
    assert '"station_fps": "x"' in path.read_text(encoding="utf-8")


def test_save_works_again_once_the_file_is_fixed(tmp_path, monkeypatch):
    path = tmp_path / "config.json"
    monkeypatch.setenv("SESTUDIO_CONFIG", str(path))
    path.write_text("{oops", encoding="utf-8")
    load_config()
    path.write_text('{"lang": "vo"}', encoding="utf-8")
    cfg = load_config()
    cfg.lang = "vostfr"
    save_config(cfg)
    assert load_config().lang == "vostfr"


def test_concurrent_updates_do_not_lose_each_other(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    save_config(AppConfig())

    def add(i):
        def change(cfg):
            cfg.disabled_sites = [*cfg.disabled_sites, f"s{i}"]
            time.sleep(0.01)  # widens the load-to-save window

        update_config(change)

    threads = [threading.Thread(target=add, args=(i,)) for i in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(load_config().disabled_sites) == [f"s{i}" for i in range(8)]


def test_a_load_sees_an_edit_made_on_disk(tmp_path, monkeypatch):
    path = tmp_path / "config.json"
    monkeypatch.setenv("SESTUDIO_CONFIG", str(path))
    path.write_text('{"lang": "vf"}')
    assert load_config().lang == "vf"
    path.write_text('{"lang": "vostfr"}')  # a different size: the cache key changes
    assert load_config().lang == "vostfr"


def test_mutating_a_loaded_config_does_not_leak(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    save_config(AppConfig(lang="vf"))
    load_config().disabled_sites.append("x")
    load_config().lang = "changed"
    again = load_config()
    assert again.lang == "vf"
    assert again.disabled_sites == []


def test_a_save_is_seen_by_the_next_load(tmp_path, monkeypatch):
    monkeypatch.setenv("SESTUDIO_CONFIG", str(tmp_path / "config.json"))
    save_config(AppConfig(lang="vf"))
    assert load_config().lang == "vf"
    save_config(AppConfig(lang="vo"))
    assert load_config().lang == "vo"


def test_a_corrupt_file_is_not_served_from_the_cache(tmp_path, monkeypatch):
    path = tmp_path / "config.json"
    monkeypatch.setenv("SESTUDIO_CONFIG", str(path))
    save_config(AppConfig(lang="vf"))
    load_config()
    path.write_text("{not json")
    assert load_config().lang == "vf"  # defaults, flagged unreadable
    with pytest.raises(RuntimeError):
        save_config(AppConfig(lang="vo"))
    assert path.read_text() == "{not json"


@pytest.mark.parametrize("saved, read", [(0, 0), (2, 4), (3, 4), (4, 4), (8, 8)])
def test_a_repeated_frames_choice_no_longer_offered_reads_as_4(
    saved, read, tmp_path, monkeypatch
):
    path = tmp_path / "config.json"
    path.write_text(f'{{"ai_max_hold": {saved}}}')
    monkeypatch.setenv("SESTUDIO_CONFIG", str(path))
    assert load_config().ai_max_hold == read
