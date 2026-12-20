#!/bin/bash
# Startet die Mobile Musikschule lokal und öffnet sie im Browser.
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js fehlt. Bitte von https://nodejs.org die Version 22 (LTS) installieren und erneut starten."
  read -r -p "Enter zum Schließen …"
  exit 1
fi

[ -f .env ] || cp .env.example .env

STAND="$(git rev-parse HEAD 2>/dev/null || date +%s)"
if [ ! -d node_modules ] || [ ! -f .next/BUILD_ID ] || [ "$(cat .next/.musikschule-stand 2>/dev/null)" != "$STAND" ]; then
  echo "Erster Start oder neue Version: Installation und Aufbau (einige Minuten) …"
  npm ci --no-audit --no-fund
  npm run build
  echo "$STAND" > .next/.musikschule-stand
fi

echo "Datenbank wird geprüft …"
npm run db:deploy

( sleep 4; open "http://localhost:3000" ) &
echo "Die Mobile Musikschule läuft unter http://localhost:3000 – zum Beenden dieses Fenster schließen."
npm run start -- -H 127.0.0.1 -p 3000
