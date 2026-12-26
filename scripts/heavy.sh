#!/usr/bin/env bash
# Run a heavy command (tests, a build, a browser script), one at a time across every
# worktree on this machine, at low priority and with a memory cap:
#
#   scripts/heavy.sh uv run pytest tests/test_x.py
#
# Not for servers or previews: they would hold the queue, and whatever the
# command leaves running is stopped when it ends.
set -u

# Already queued, on CI, or without the Linux tools (Git for Windows): just run it.
if [ -n "${SESTUDIO_HEAVY:-}${CI:-}" ] || ! command -v flock >/dev/null || ! systemctl --user show-environment >/dev/null 2>&1; then
  exec "$@"
fi
export SESTUDIO_HEAVY=1

lock=/tmp/sestudio-heavy.lock
exec 9>>"$lock"
if ! flock -n 9; then
  echo "heavy: waiting for: $(cat "$lock")" >&2
  flock 9
fi
echo "$PWD: $*" >"$lock"

unit=sestudio-heavy-$$.scope
trap 'systemctl --user stop "$unit" 2>/dev/null' EXIT
trap 'exit 143' TERM INT HUP

# No swap, so a runaway is killed (exit 137) instead of stalling the whole machine.
# The lock (9) is closed for the command, or a process it leaks would keep the queue.
systemd-run --user --scope --quiet --collect --unit="$unit" \
  -p MemoryMax=6G -p MemorySwapMax=0 -p TimeoutStopSec=5 \
  nice -n 10 "$@" <&0 9>&- &
wait $!
