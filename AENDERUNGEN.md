# Änderungen gegenüber Band Office

Dieses Repository ist eine veränderte Fassung von [Band Office](https://github.com/band-office/band-office) (Apache-2.0).
Nach Abschnitt 4 b der Apache-Lizenz sind geänderte Dateien hier vermerkt. Der unveränderte Stand des Originals liegt im Zweig `upstream-main`.

Ausgangsstand: Band Office Commit `4f74c5f` (Desktop v0.1.0-alpha.17)

## Phase 0 – Eigene Identität

- `package.json`: Paketname, Beschreibung, App-Kennung `de.mobile-musikschule.app`, Produktname
- `desktop/main.mjs`: App-Name, Datenordner `MobileMusikschule`, Fenstertitel
- `src/app/layout.tsx`: Titel, Sprache `de`, Symbol
- `src/components/brand-mark.tsx`, `public/brand/musikschule-mark*.svg`: eigenes Logo statt Band-Office-Logo
- `src/lib/db.ts`, `scripts/deploy-sqlite-migrations.mjs`, `.env.example`: Datenbankdatei `data/musikschule.db`
- `scripts/audit-release.mjs`: neue App-Kennung
- `README.md` neu (Deutsch); das Original liegt unter `docs/README.band-office.md`
- `NOTICE`: Abschnitt zur Mobilen Musikschule ergänzt
- `start-musikschule.command`: Startskript für den Mac

## Phase 1 – Eindeutschung

- `src/lib/format.ts`: Datum, Uhrzeit und Beträge im deutschen Format, Währung Euro
- Oberflächentexte in `src/app/` und `src/components/` ins Deutsche übersetzt
- Nicht benötigte Bereiche (Uniformen, CutTime-Import, Eltern-Portal) aus der Navigation ausgeblendet, nicht gelöscht
