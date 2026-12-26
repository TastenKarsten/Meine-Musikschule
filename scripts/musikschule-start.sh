#!/bin/bash
# Musikschule: gemeinsamer Start für den Mac. Aufruf: musikschule-start.sh [lokal|wlan]
set -e
cd "$(dirname "$0")/.."
trap 'echo ""; echo "Beim Start ist ein Fehler aufgetreten (siehe oben)."; read -r -p "Enter zum Schließen …"' ERR
MODUS="${1:-lokal}"
PORT=3000

# Doppelklick startet ohne Login-Shell: übliche Node.js-Orte ergänzen.
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
  echo "Node.js (Version 22 LTS) fehlt oder ist zu alt."
  echo "Die Download-Seite öffnet sich: „macOS Installer (.pkg)“ laden, installieren, dann erneut starten."
  open "https://nodejs.org/de/download" 2>/dev/null || true
  read -r -p "Enter zum Schließen …"
  exit 1
fi

[ -f .env ] || cp .env.example .env

# Neu aufbauen nur, wenn sich das Programm geändert hat (mit Git: Commit, sonst Prüfsumme der Quellen).
if [ -d .git ]; then
  STAND="$(git rev-parse HEAD)"
else
  STAND="$(find src prisma public scripts package.json package-lock.json -type f -not -path "src/generated/*" -print0 2>/dev/null | LC_ALL=C sort -z | xargs -0 shasum | shasum | cut -d' ' -f1)"
fi
if [ ! -d node_modules ] || [ ! -f .next/BUILD_ID ] || [ "$(cat .next/.musikschule-stand 2>/dev/null)" != "$STAND" ]; then
  echo "Erster Start oder neue Version: Installation und Aufbau (einige Minuten) …"
  npm ci --no-audit --no-fund
  npm run build
  echo "$STAND" > .next/.musikschule-stand
fi

# Hilfsprogramm für die Kalender-App. Fehlt es, läuft die Musikschule trotzdem.
bash scripts/mac-kalender/bauen.sh || echo "Hinweis: Das Kalender-Hilfsprogramm konnte nicht gebaut werden."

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

# Läuft noch eine ältere Musikschule auf dem Port (z. B. vergessenes Fenster), wird sie beendet,
# damit der Browser nicht die alte Version zeigt. Andere Programme auf dem Port bleiben unberührt.
belegt() { nc -z 127.0.0.1 "$PORT" >/dev/null 2>&1; }
if belegt; then
  ALT="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null || true)"
  [ -n "$ALT" ] || ALT="$(pgrep -f '^next-server' 2>/dev/null || true)"
  for PID in $ALT; do
    if ps -o command= -p "$PID" 2>/dev/null | grep -qE "next-server|next start"; then
      echo "Eine ältere Musikschule läuft noch und wird beendet …"
      kill "$PID" 2>/dev/null || true
    fi
  done
  for _ in 1 2 3 4 5; do belegt || break; sleep 1; done
  if belegt; then
    echo "Port $PORT ist durch ein anderes Programm belegt. Bitte den Mac neu starten und es erneut versuchen."
    read -r -p "Enter zum Schließen …"
    exit 1
  fi
fi

( sleep 4; open "http://localhost:$PORT" ) &
echo "Die Mobile Musikschule läuft – zum Beenden dieses Fenster schließen."
npx next start -H "$HOST" -p "$PORT"
