#!/bin/bash
# Musikschule: gemeinsamer Start für den Mac. Aufruf: musikschule-start.sh [lokal|wlan]
set -e
cd "$(dirname "$0")/.."
MODUS="${1:-lokal}"
PORT=3000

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

if [ "$MODUS" = "wlan" ]; then
  HOST=0.0.0.0
  export MUSIKSCHULE_WLAN_HTTP=1
  NAME="$(scutil --get LocalHostName 2>/dev/null || hostname -s).local"
  IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
  echo ""
  echo "iPhone und iPad (im selben WLAN) öffnen in Safari:"
  echo "   http://$NAME:$PORT"
  [ -n "$IP" ] && echo "   oder http://$IP:$PORT"
  echo "Dann Teilen-Symbol → „Zum Home-Bildschirm“."
  echo "Hinweis: Im WLAN ist die Verbindung nicht zusätzlich verschlüsselt (http). Nur im eigenen, geschützten WLAN nutzen."
  echo ""
else
  HOST=127.0.0.1
fi

( sleep 4; open "http://localhost:$PORT" ) &
echo "Die Mobile Musikschule läuft – zum Beenden dieses Fenster schließen."
npx next start -H "$HOST" -p "$PORT"
