#!/bin/bash
# uninstall-macos.sh — Remove ClawTaskbar LaunchAgent (disables login autostart)

set -euo pipefail

LABEL="com.clawtaskbar"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"

if [ ! -f "$PLIST" ]; then
  echo "ℹ️  No LaunchAgent found at $PLIST — nothing to remove."
  exit 0
fi

launchctl unload "$PLIST" 2>/dev/null || true
rm -f "$PLIST"

echo "✅  ClawTaskbar login autostart has been removed."
