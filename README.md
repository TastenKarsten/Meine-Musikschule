# Deine Mobile Musikschule

Verwaltungssoftware für eine private, mobile Musikschule. Läuft zunächst **lokal auf dem Mac** und wird im Browser bedient. Alle Daten bleiben auf deinem Rechner.

Grundlage ist das Open-Source-Projekt [Band Office](https://github.com/band-office/band-office) (Apache-2.0). Was gegenüber dem Original geändert wurde, steht in [AENDERUNGEN.md](./AENDERUNGEN.md).

## Installieren auf dem Mac

Einmalig:

1. [Node.js](https://nodejs.org/de/download) installieren: „macOS Installer (.pkg)“, Version 22 (LTS).
2. Das Programm **Terminal** öffnen (Spotlight: ⌘ + Leertaste, „Terminal“ tippen) und diese eine Zeile einfügen, dann Enter:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/TastenKarsten/Meine-Musikschule/main/scripts/installieren.sh | bash
   ```

   Das lädt die Musikschule nach `~/MobileMusikschule` und legt zwei Startsymbole auf den Schreibtisch.
   Dieselbe Zeile holt später auch neue Versionen. Deine Daten bleiben dabei erhalten.

## Starten

- Auf dem Schreibtisch doppelt auf **„Musikschule starten“** klicken.
  Beim ersten Mal installiert das Skript alles Nötige und richtet die Datenbank ein (dauert ein paar Minuten).
- Der Browser öffnet sich automatisch unter <http://localhost:3000>.
- Beim allerersten Start legst du dein Konto an (Passwort mit mindestens 12 Zeichen). „Leeres Programm“ wählen, nicht die Demo.
- Zum Beenden das Terminal-Fenster schließen.

### Schon als ZIP heruntergeladen?

macOS blockiert Startdateien aus einem ZIP-Download aus dem Internet („kann nicht geöffnet werden“). Am einfachsten die Installationszeile oben verwenden. Alternativ im Terminal:

```bash
bash ~/Downloads/Meine-Musikschule-main/start-musikschule-wlan.command
```

(Pfad an den Ort anpassen, an dem der entpackte Ordner liegt. Den Ordner kann man auch ins Terminal-Fenster ziehen.)

### Auf iPhone und iPad (im WLAN zu Hause)

- Auf dem Mac statt dessen **„Musikschule starten (iPhone und iPad)“** doppelklicken.
- Das Terminal zeigt eine Adresse wie `http://Karstens-MacBook.local:3000`. Diese in Safari auf iPhone oder iPad öffnen.
- In Safari Teilen-Symbol → **„Zum Home-Bildschirm“**. Dann startet die Musikschule wie eine App.
- Der Mac muss dafür eingeschaltet sein und die App laufen. Beim ersten Start fragt macOS, ob eingehende Verbindungen erlaubt werden: „Erlauben“.
- Die Verbindung im WLAN ist nicht zusätzlich verschlüsselt (http). Nur im eigenen, mit Passwort geschützten WLAN nutzen. Unterwegs-Zugriff folgt später (Phase 8).

## Abrechnung mit StarMoney

1. **Abrechnung → Einstellungen**: Anschrift, Steuernummer, IBAN und Gläubiger-ID eintragen.
2. **Abrechnung → Import aus StarMoney** (einmalig): In StarMoney das Adressbuch als CSV exportieren und hier hochladen. Nach der Vorschau werden daraus Rechnungsempfänger mit IBAN und Mandat.
3. Unter **Personen** jedem Schüler seinen Rechnungsempfänger zuordnen.
4. Monatlich: **Rechnungslauf** → Entwürfe prüfen → **Alle festschreiben**.
5. **Sammellastschrift** → Datei erstellen und herunterladen. In StarMoney (unter Parallels): Sammelaufträge → Import → Datei wählen, prüfen, senden.

Festgeschriebene Rechnungen lassen sich nicht mehr ändern, nur stornieren (GoBD). Die Druckansicht speichert in Safari über „Drucken“ → „Als PDF sichern“.

## Bewertung und Zeugnisse

1. **Bewertung → Schüler** wählen und den **Lernstand** erfassen: sieben Kriterien in Stufen von 1 (Erste Schritte) bis 5, dazu Stärken, Repertoire und Ziele. Jeder neue Lernstand zeigt den Fortschritt zum vorherigen.
2. **Neues Zeugnis**: Der Entwurf wird aus dem neuesten Lernstand und den **Textbausteinen** zusammengesetzt. Bausteine lassen sich unter „Textbausteine“ anpassen.
3. Text bearbeiten, auf Wunsch **mit lokaler KI überarbeiten**, dann **abschließen** und drucken.

Die KI ist ausgeschaltet, bis sie unter **Bewertung → KI** eingeschaltet wird. Sie läuft kostenlos auf dem Mac mit [Ollama](https://ollama.com) (`ollama pull gemma3:12b`). Es werden nur Adressen im eigenen Netz angenommen, und der Name wird vor der Übergabe durch einen Platzhalter ersetzt.

## Steuer und WISO Steuer

1. **Steuer → Ausgaben**: Jede Ausgabe mit Betrag, Kategorie und Beleg erfassen. Auf dem iPhone den Beleg direkt fotografieren.
2. **Steuer → Fahrtenbuch**: Fahrten aus dem Stundenplan übernehmen (2 × Entfernung des Unterrichtsorts) oder selbst eintragen. Es gilt 0,30 € je km.
3. **Steuer → Übersicht**: Hier steht die Einnahmen-Überschuss-Rechnung des Jahres. Einnahmen zählen nach Zahlungseingang. Dazu zeigt die Übersicht, wie viel von der Kleinunternehmergrenze erreicht ist.
4. **Export für WISO**: Die ZIP-Datei enthält Übersicht, Einnahmen, Ausgaben, Fahrtenbuch (CSV für Excel/Numbers) und alle Belege. Die Summen werden in WISO Steuer in die Anlage EÜR übertragen.

Die App ersetzt keine Steuerberatung.

## Kalender und Ferien

**Am einfachsten ohne Passwort:** In der App **Unterricht → Kalender → Kalender-App auf diesem Mac verbinden** öffnen, die Namen der Kalender eintragen, z. B. `Musikschule, Ferien/Feiertage`, und auf **Verbinden** klicken. Beim ersten Mal fragt der Mac, ob „Musikschule Kalender“ zugreifen darf. Das kleine Hilfsprogramm dafür baut die App beim Start selbst (nötig sind Apples kostenlose Befehlszeilenwerkzeuge, `xcode-select --install`). Termine mit Eingeladenen lassen sich nur ansehen, damit keine Nachrichten verschickt werden. Jeder Mac, auf dem die App läuft, braucht die Erlaubnis einmal selbst.

Alternativ direkt über iCloud:

1. Auf [account.apple.com](https://account.apple.com) unter **Anmelden und Sicherheit → App-spezifische Passwörter** ein Passwort erzeugen, z. B. mit dem Namen „Musikschule-App“.
2. In der App **Unterricht → Kalender → iCloud-Kalender verbinden** öffnen: Apple-ID, das app-spezifische Passwort und die Kalendernamen eintragen, z. B. `Musikschule` oder `Musikschule, Ferien`.
3. Die Termine erscheinen im **Wochenplan** neben den Unterrichtsstunden. Die App lädt höchstens alle 10 Minuten neu; ohne Internet zeigt sie den letzten Stand.
4. Die Thüringer Schulferien kommen unter **Unterricht → Ferien und freie Tage** in die App. Sie stehen im Wochenplan als Markierung am Tag, und an diesen Tagen fällt der Unterricht aus.

### Wochenplan bearbeiten

Der Wochenplan ist ein Kalender: Tage als Spalten, Uhrzeit von oben nach unten. Unterricht ist blau, Kalendertermine sind violett.

- **Verschieben:** Eintrag mit der Maus ziehen. Auf iPhone und iPad den Eintrag kurz halten, dann ziehen. Bei Unterricht fragt die App, ob nur dieser Termin oder ab dann jede Woche verschoben wird; bei einer Terminserie aus dem Kalender, ob nur dieser Termin oder die ganze Serie.
- **Ändern:** Eintrag antippen. Unterricht lässt sich dort verschieben, absagen (mit „wird nachgeholt“) oder wieder zurücknehmen. Kalendertermine lassen sich mit Titel, Ort und Zeit ändern oder löschen.
- **Neu eintragen:** In eine freie Stelle tippen. Dann entweder Unterricht für einen Vertrag als festen Wochentermin eintragen oder einen Termin in den Kalender schreiben.
- Änderungen an Kalenderterminen landen direkt in deinem Kalender und erscheinen auf allen Geräten, mit denen er abgeglichen wird. Termine aus einem Kalender-Link lassen sich nur ansehen.
- Unter **Liste** gibt es weiterhin die Listenansicht.

Das iCloud-Passwort bleibt nur in der Datenbank auf dem Mac und kommt nicht in die Sicherung. Es lässt sich bei Apple jederzeit widerrufen. Ein öffentlicher iCloud-Link wird bewusst nicht empfohlen, weil darüber Schülernamen für jeden mit dem Link lesbar wären.

## Wo liegen die Daten?

- Datenbank: `~/MobileMusikschule/data/musikschule.db`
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
| 4 | Abrechnung: Rechnungen (GoBD), SEPA-Sammellastschrift für StarMoney, Mahnungen ✅ |
| 5 | Steuer: Ausgaben, Fahrtenbuch, EÜR-Export für WISO ✅ |
| 6 | E-Rechnung (ZUGFeRD/XRechnung) |
| 7 | Automatische Sicherung, Datenschutz-Werkzeuge |
| 8 | Zugriff von iPad/iPhone und Web |
