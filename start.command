#!/bin/bash
# Double-click to start the character sheet and open it in your browser.
# If Tailscale is running, the sheet is also served on this Mac's Tailscale address.
cd "$(dirname "$0")"
PORT="${PORT:-5050}"
HOST="127.0.0.1"
TS_BIN="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
TS_IP="$("$TS_BIN" ip -4 2>/dev/null | head -1)"
if [ -n "$TS_IP" ]; then
  HOST="$HOST,$TS_IP"
  TS_NAME="$("$TS_BIN" status --json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))' 2>/dev/null)"
  echo "On your other Tailscale devices, open: http://${TS_NAME:-$TS_IP}:$PORT"
fi
export HOST PORT
(sleep 1.5 && open "http://localhost:$PORT") &
exec python3 server.py
