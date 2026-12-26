from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any


def write_json_atomic(
    path: Path, obj: Any, *, mode: int | None = None, indent: int | None = None
) -> None:
    """`write_bytes_atomic`, for *obj* as JSON."""
    write_bytes_atomic(path, json.dumps(obj, indent=indent).encode(), mode=mode)


def write_bytes_atomic(path: Path, data: bytes, *, mode: int | None = None) -> None:
    """Write *data* so a reader or a crash sees the old file or the new one.

    The temp name is unique per process and thread, so two writers never share
    one; the data is fsynced before ``os.replace`` swaps it in. *mode* is applied
    when the file is created (e.g. ``0o600`` for secrets). Raises ``OSError``.
    """
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode or 0o666)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
