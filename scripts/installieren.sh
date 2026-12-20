#!/bin/bash
# Musikschule: Installation und Aktualisierung auf dem Mac, ohne Git-Kenntnisse.
# Aufruf im Terminal (eine Zeile):
#   curl -fsSL https://raw.githubusercontent.com/TastenKarsten/Meine-Musikschule/main/scripts/installieren.sh | bash
# Lädt die aktuelle Version nach ~/MobileMusikschule. Datenbank (data/) und .env bleiben bei
# einer Aktualisierung unangetastet. Auf dem Schreibtisch entstehen zwei Startsymbole.
set -euo pipefail

ZIEL="${MUSIKSCHULE_ZIEL:-$HOME/MobileMusikschule}"
QUELLE="${MUSIKSCHULE_QUELLE:-https://codeload.github.com/TastenKarsten/Meine-Musikschule/zip/refs/heads/main}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Mobile Musikschule wird nach $ZIEL geladen …"
curl -fsSL "$QUELLE" -o "$TMP/app.zip"
if command -v ditto >/dev/null 2>&1; then ditto -x -k "$TMP/app.zip" "$TMP/x"; else mkdir -p "$TMP/x" && unzip -q "$TMP/app.zip" -d "$TMP/x"; fi
QUELLORDNER="$(find "$TMP/x" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
[ -n "$QUELLORDNER" ] || { echo "Download unvollständig. Bitte erneut versuchen."; exit 1; }

mkdir -p "$ZIEL/data"
# --delete entfernt veraltete Programmdateien. Ausgeschlossenes (Daten, .env, Installationen) bleibt erhalten.
rsync -a --delete --exclude '/data/' --exclude '/.env' --exclude '/node_modules/' --exclude '/.next/' "$QUELLORDNER"/ "$ZIEL"/
chmod +x "$ZIEL"/*.command "$ZIEL"/scripts/*.sh
xattr -dr com.apple.quarantine "$ZIEL" 2>/dev/null || true

SCHREIBTISCH="$HOME/Desktop"
if [ -d "$SCHREIBTISCH" ]; then
  printf '#!/bin/bash\nexec bash "%s/scripts/musikschule-start.sh" lokal\n' "$ZIEL" > "$SCHREIBTISCH/Musikschule starten.command"
  printf '#!/bin/bash\nexec bash "%s/scripts/musikschule-start.sh" wlan\n' "$ZIEL" > "$SCHREIBTISCH/Musikschule starten (iPhone und iPad).command"
  chmod +x "$SCHREIBTISCH/Musikschule starten.command" "$SCHREIBTISCH/Musikschule starten (iPhone und iPad).command"
fi

echo ""
echo "Fertig. Auf dem Schreibtisch liegen jetzt zwei Startsymbole:"
echo "  • „Musikschule starten“ – nur auf diesem Mac"
echo "  • „Musikschule starten (iPhone und iPad)“ – auch für iPhone und iPad im WLAN"
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "Es fehlt noch Node.js. Die Download-Seite öffnet sich gleich: dort „macOS Installer (.pkg)“ (LTS) laden und installieren."
  open "https://nodejs.org/de/download" 2>/dev/null || true
fi
