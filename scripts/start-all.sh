#!/usr/bin/env bash
# Starts Laya (../laya-mcp) and the Morph dev server together; Ctrl-C stops both.
#   bun run start:all
# Settings: LAYA_MCP_DIR (default ../laya-mcp), LAYA_PORT (8766), MORPH_PORT (3000).
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
laya_dir="${LAYA_MCP_DIR:-$here/../laya-mcp}"
laya_port="${LAYA_PORT:-8766}"
morph_port="${MORPH_PORT:-3000}"
pids=()

in_use() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# A process and all its descendants, deepest first: bun dev runs Next.js two levels down.
tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do tree "$child"; done
  echo "$1"
}

cleanup() {
  trap - INT TERM EXIT
  local all=()
  for pid in "${pids[@]:-}"; do [ -n "$pid" ] && all+=($(tree "$pid")); done
  [ ${#all[@]} -gt 0 ] && kill -TERM "${all[@]}" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

if in_use "$laya_port"; then
  echo "Laya: already running on port $laya_port"
elif [ -d "$laya_dir" ]; then
  echo "Laya: starting in $laya_dir (first load ~30 s)…"
  # Process substitution (not a pipe) so $! is the server itself, not the log prefixer.
  (cd "$laya_dir" && exec uv run laya-run serve --port "$laya_port") > >(sed -u 's/^/[laya]  /') 2>&1 &
  pids+=($!)
else
  echo "Laya: $laya_dir not found, Morph will use the keyword rules only (set LAYA_MCP_DIR)"
fi

if in_use "$morph_port"; then
  echo "Morph: port $morph_port is busy; stop the other server first" >&2
  exit 1
fi
echo "Morph: http://localhost:$morph_port"
(cd "$here" && LAYA_URL="http://127.0.0.1:$laya_port" exec bun dev -p "$morph_port") > >(sed -u 's/^/[morph] /') 2>&1 &
pids+=($!)

wait
