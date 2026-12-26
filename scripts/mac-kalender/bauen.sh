#!/bin/bash
# Musikschule: baut das Hilfsprogramm für die Kalender-App von macOS. Aufruf durch musikschule-start.sh.
# Neu gebaut wird nur bei geändertem Quelltext, denn danach fragt macOS erneut nach dem Kalenderzugriff.
set -euo pipefail
[ "$(uname)" = "Darwin" ] || exit 0
HIER="$(cd "$(dirname "$0")" && pwd)"
ORDNER="${MUSIKSCHULE_KALENDER_ORDNER:-$HOME/Library/Application Support/MobileMusikschule}"
APP="$ORDNER/Musikschule Kalender.app"
STAND="$(cat "$HIER/main.swift" "$HIER/Info.plist" | shasum | cut -d' ' -f1)"
if [ -d "$APP" ] && [ "$(cat "$ORDNER/kalender-stand" 2>/dev/null)" = "$STAND" ]; then exit 0; fi
# Ohne Entwicklerwerkzeuge würde schon der Aufruf von swiftc ein Installationsfenster öffnen.
if ! xcode-select -p >/dev/null 2>&1; then
  echo "Hinweis: Für die Verbindung zur Kalender-App fehlen Apples kostenlose Befehlszeilenwerkzeuge (xcode-select --install)."
  exit 0
fi
echo "Kalender-Hilfsprogramm wird gebaut …"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
NEU="$TMP/Musikschule Kalender.app"
mkdir -p "$NEU/Contents/MacOS" "$ORDNER"
cp "$HIER/Info.plist" "$NEU/Contents/Info.plist"
xcrun swiftc -O -swift-version 5 -target "$(uname -m)-apple-macosx13.0" "$HIER/main.swift" -o "$NEU/Contents/MacOS/musikschule-kalender"
codesign --force --sign - --identifier de.mobile-musikschule.kalender "$NEU"
rm -rf "$APP"
mv "$NEU" "$APP"
echo "$STAND" > "$ORDNER/kalender-stand"
