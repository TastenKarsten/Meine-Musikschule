# Deine Mobile Musikschule

Verwaltungssoftware für eine private, mobile Musikschule. Läuft zunächst **lokal auf dem Mac** und wird im Browser bedient. Alle Daten bleiben auf deinem Rechner.

Grundlage ist das Open-Source-Projekt [Band Office](https://github.com/band-office/band-office) (Apache-2.0). Was gegenüber dem Original geändert wurde, steht in [AENDERUNGEN.md](./AENDERUNGEN.md).

## Starten auf dem Mac

Einmalig vorbereiten:

1. [Node.js](https://nodejs.org) in Version 22 (LTS) installieren.
2. Dieses Repository herunterladen (grüner Knopf „Code“ → „Download ZIP“ oder `git clone`).

Danach jedes Mal:

- Im Finder doppelt auf **`start-musikschule.command`** klicken.
  Beim ersten Mal installiert das Skript alles Nötige und richtet die Datenbank ein (dauert ein paar Minuten).
- Der Browser öffnet sich automatisch unter <http://localhost:3000>.
- Beim allerersten Start legst du dein Konto an (Passwort mit mindestens 12 Zeichen). „Leeres Programm“ wählen, nicht die Demo.
- Zum Beenden das Terminal-Fenster schließen.

### Auf iPhone und iPad (im WLAN zu Hause)

- Auf dem Mac statt dessen **`start-musikschule-wlan.command`** doppelklicken.
- Das Terminal zeigt eine Adresse wie `http://Karstens-MacBook.local:3000`. Diese in Safari auf iPhone oder iPad öffnen.
- In Safari Teilen-Symbol → **„Zum Home-Bildschirm“**. Dann startet die Musikschule wie eine App.
- Der Mac muss dafür eingeschaltet sein und die App laufen. Beim ersten Start fragt macOS, ob eingehende Verbindungen erlaubt werden: „Erlauben“.
- Die Verbindung im WLAN ist nicht zusätzlich verschlüsselt (http). Nur im eigenen, mit Passwort geschützten WLAN nutzen. Unterwegs-Zugriff folgt später (Phase 8).

Falls macOS das Skript blockiert: Rechtsklick → „Öffnen“.

## Wo liegen die Daten?

- Datenbank: `data/musikschule.db` im Programmordner
- Verschlüsselte Sicherung: in der App unter **Einstellungen → Sicherung**. Die Sicherung bitte auf eine externe Platte oder in einen Cloud-Ordner legen.
- FileVault (Festplattenverschlüsselung) auf dem Mac sollte eingeschaltet sein.

## Regeln für die Entwicklung

- Das Original (`upstream-main`) wird nie verändert. Eigene Entwicklung in `main` und Feature-Zweigen.
- Datenbank nur ergänzen: neue Tabellen mit Präfix `Ms`, bestehende Modelle nicht ungeprüft ändern.
- Keine echten Schülerdaten in Tests oder im Repository.
- Keine kostenpflichtigen Dienste ohne Rücksprache.

## Entwicklung

```bash
cp .env.example .env
npm ci
npm run db:deploy
npm run dev      # http://localhost:3000
npm test         # Unit-Tests mit erfundenen Demodaten
```

## Fahrplan

| Phase | Inhalt |
| --- | --- |
| 0 | Eigene Identität, lokaler Start ✅ |
| 1 | Deutsche Oberfläche, Euro, deutsches Datumsformat, iPhone/iPad im WLAN ✅ |
| 2 | Stammdaten: Adressen, Rechnungsempfänger, Unterrichtsorte ✅ |
| 3 | Unterricht: Tarife, Verträge, Stundenplan, Ferien, Ausfälle ✅ |
| 4 | Abrechnung: Rechnungen (GoBD), SEPA, Mahnungen |
| 5 | Steuer: Ausgaben, Fahrtenbuch, EÜR-Export für WISO |
| 6 | E-Rechnung (ZUGFeRD/XRechnung) |
| 7 | Automatische Sicherung, Datenschutz-Werkzeuge |
| 8 | Zugriff von iPad/iPhone und Web |
