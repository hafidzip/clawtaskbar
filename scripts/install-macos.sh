#!/bin/bash
# install-macos.sh — Register ClawTaskbar as a Login Item via LaunchAgent
# Run this once after copying ClawTaskbar to your preferred location.

set -euo pipefail

LABEL="com.clawtaskbar"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BINARY="$SCRIPT_DIR/ClawTaskbar"
AGENTS_DIR="$HOME/Library/LaunchAgents"
PLIST="$AGENTS_DIR/${LABEL}.plist"

# ── Sanity checks ──────────────────────────────────────────────────────────────
if [ ! -f "$BINARY" ]; then
  echo "❌  ClawTaskbar binary not found at:"
  echo "    $BINARY"
  echo "    Make sure you run this script from the same folder as ClawTaskbar."
  exit 1
fi

chmod +x "$BINARY"

# ── Write LaunchAgent plist ────────────────────────────────────────────────────
mkdir -p "$AGENTS_DIR"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>

  <key>ProgramArguments</key>
  <array>
    <string>${BINARY}</string>
  </array>

  <!-- Start automatically when the user logs in -->
  <key>RunAtLoad</key>
  <true/>

  <!-- Do not restart on crash (change to <true/> if desired) -->
  <key>KeepAlive</key>
  <false/>

  <key>StandardOutPath</key>
  <string>${HOME}/Library/Logs/ClawTaskbar.log</string>

  <key>StandardErrorPath</key>
  <string>${HOME}/Library/Logs/ClawTaskbar.error.log</string>
</dict>
</plist>
EOF

# ── Load the agent (unload first in case it was already registered) ────────────
launchctl unload "$PLIST" 2>/dev/null || true
launchctl load   "$PLIST"

echo ""
echo "✅  ClawTaskbar will now launch automatically at login."
echo "    Plist: $PLIST"
echo "    Binary: $BINARY"
echo ""
echo "    To unregister run: ./uninstall-macos.sh"
