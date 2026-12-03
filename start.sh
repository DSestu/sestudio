#!/usr/bin/env bash
set -euo pipefail
# Rebuild the frontend first, so the server serves the current source.
"$(dirname "$0")/build.sh"
# uvx ignores uv.lock, so pin to it through constraints (see start.bat).
pins="${TMPDIR:-/tmp}/sestudio-constraints.txt"
uv export --frozen --no-hashes --no-emit-project --no-dev --no-header -o "$pins" >/dev/null
uvx -c "$pins" --with-editable ".[station]" sestudio serve "$@"
