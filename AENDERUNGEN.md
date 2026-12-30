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
- `start-musikschule.command`, `start-musikschule-wlan.command`, `scripts/musikschule-start.sh`: Startskripte für den Mac

## Phase 1 – Eindeutschung

- `src/lib/format.ts`: Datum, Uhrzeit und Beträge im deutschen Format, Währung Euro
- Oberflächentexte in `src/app/` und `src/components/` ins Deutsche übersetzt
- `src/lib/format.ts`: deutsche Bezeichnungen für alle Statuswerte
- `src/lib/agreement.ts`: deutscher Standardtext für den Leihvertrag
- `src/musikschule/config.ts` (neu): Schalter für ausgeblendete Bereiche. CutTime-Import und Jahreswechsel sind ausgeblendet, nicht gelöscht
- `tests/*.test.ts`: Erwartete Meldungen auf Deutsch, README-Prüfung auf `docs/README.band-office.md`

## Zugriff von iPhone und iPad

- `src/app/manifest.ts` (neu), `public/brand/musikschule-*.png`: Web-App-Manifest und Symbole für den Home-Bildschirm
- `src/app/layout.tsx`: Viewport und Apple-Web-App-Angaben
- `src/proxy.ts`: Manifest ohne Anmeldung abrufbar
- `src/lib/auth.ts`: Mit `MUSIKSCHULE_WLAN_HTTP=1` funktioniert die Anmeldung auch über http im Heim-WLAN

## Phase 2 – Stammdaten

- `prisma/schema.prisma`: neue Tabellen `MsPersonDetails`, `MsBillingParty`, `MsStudentBilling`, `MsLocation`, `MsSubject`; in `Program` und `Person` nur Rückverweise ergänzt (keine neuen Spalten in bestehenden Tabellen)
- `prisma/migrations/20261220170000_musikschule_stammdaten` (neu): legt nur neue Tabellen an
- `src/musikschule/` (neu): Dienste, Prüfregeln (IBAN, PLZ), Server-Aktionen, Bausteine
- `src/app/(director)/stammdaten/page.tsx` (neu): Rechnungsempfänger, Unterrichtsorte, Fächer
- `src/app/(director)/roster/[id]/page.tsx`: Bereich „Anschrift und Einwilligungen“ und „Rechnung geht an“ eingefügt, restliche Texte übersetzt
- `src/components/app-shell.tsx`: Menüpunkt „Stammdaten“
- `src/app/api/backup/route.ts`: neue Tabellen auch im lesbaren Export
- `src/app/globals.css`: Klasse `.ms-tabs`
- `scripts/test-desktop-runtime.mjs`: neue Migration in der erwarteten Liste
- `tests/musikschule-stammdaten.test.ts` (neu)

## Start auf dem Mac ohne Git

- `scripts/installieren.sh` (neu): lädt die aktuelle Version per `curl` nach `~/MobileMusikschule` (ohne Gatekeeper-Sperre), behält `data/` und `.env`, legt Startsymbole auf den Schreibtisch
- `scripts/musikschule-start.sh`: findet Node.js auch beim Doppelklick, prüft die Version, baut ohne Git nur bei geänderten Quellen neu, Fenster bleibt bei Fehlern offen
- `start-musikschule*.command`: starten das Skript über `bash`, brauchen kein Ausführungsrecht mehr
## Phase 3 – Unterricht

- `prisma/schema.prisma`: neue Tabellen `MsTariff`, `MsContract`, `MsLessonSlot`, `MsHoliday`, `MsLessonException`; in `Program`, `Person`, `MsLocation`, `MsSubject` nur Rückverweise ergänzt
- `prisma/migrations/20261220180000_musikschule_unterricht` (neu): legt nur neue Tabellen an
- `src/musikschule/unterricht.ts` (neu): Kalendertage, Wochenplan mit Ferien, Ausfällen und Verlegungen, Kündigungsfrist, Euro-Eingabe
- `src/musikschule/unterricht-service.ts`, `unterricht-actions.ts` (neu): Tarife, Verträge, feste Termine (mit Überschneidungsprüfung), Ferien, Ausfälle; jeweils mit Protokolleintrag
- `src/musikschule/form-helpers.ts` (neu): gemeinsame Helfer der Server-Aktionen, aus `actions.ts` herausgezogen
- `src/app/(director)/unterricht/page.tsx` (neu): Wochenplan, Verträge, Tarife, Ferien
- `src/musikschule/components/person-musikschule-panel.tsx`: Abschnitt „Unterricht“ für Schüler
- `src/components/app-shell.tsx`: Menüpunkt „Unterricht“
- `src/app/api/backup/route.ts`: neue Tabellen im lesbaren Export
- `src/app/globals.css`: Klassen `.ms-lesson`, `.ms-day` u. a.
- `scripts/test-desktop-runtime.mjs`: erwartete Migrationen ergänzt (auch die aus Phase 2 fehlende Anzahl korrigiert)
- `tests/musikschule-unterricht.test.ts` (neu)

## Ferien Thüringen

- `src/musikschule/ferien-thueringen.ts` (neu): Schulferien Thüringen 2027 und 2028, Feiertage per Osterformel
- `src/musikschule/unterricht-service.ts`, `unterricht-actions.ts`, `src/app/(director)/unterricht/page.tsx`: Knopf „Schulferien und Feiertage Thüringen übernehmen“
- `tests/musikschule-*.test.ts`: eigene Test-Musikschule statt der Demodaten, damit die Reihenfolge der Testdateien keine Rolle spielt

## Phase 4 – Abrechnung

- `prisma/schema.prisma`: neue Tabellen `MsInvoiceSettings`, `MsNumberSequence`, `MsInvoice`, `MsInvoiceLine`, `MsPayment`, `MsReminder`, `MsDirectDebitBatch`; in `Program` und `MsBillingParty` nur Rückverweise
- `prisma/migrations/20261220190000_musikschule_abrechnung` (neu): legt nur neue Tabellen an
- `src/musikschule/abrechnung.ts`, `abrechnung-felder.ts` (neu): Nummernkreis, Prüfsumme, Steuervermerke, SEPA-XML (pain.008.001.08 und .02), CSV-Import (StarMoney)
- `src/musikschule/abrechnung-service.ts`, `abrechnung-actions.ts`, `abrechnung-anzeige.ts` (neu): Rechnungslauf, Entwürfe, Festschreiben, Storno, Zahlungen, Mahnstufen, Sammellastschrift, Adressbuch-Import
- `src/musikschule/form-helpers.ts`: `run` kann Meldung und Ziel nach der Arbeit bestimmen
- `src/app/(director)/abrechnung/` (neu): Übersicht und Rechnungsseite; `src/app/druck/rechnung/[id]` (neu): Druckansicht A4; `src/app/api/musikschule/lastschrift/[id]` (neu): XML-Download
- `src/musikschule/components/import-starmoney.tsx`, `print-button.tsx` (neu)
- `src/components/app-shell.tsx`: Menüpunkt „Abrechnung“
- `src/app/api/backup/route.ts`: neue Tabellen im lesbaren Export
- `src/app/globals.css`: Druckansicht und Kleinigkeiten
- `scripts/test-desktop-runtime.mjs`: erwartete Migrationen ergänzt
- `tests/musikschule-abrechnung.test.ts` (neu)

## Warteliste

- `prisma/schema.prisma`: neue Tabelle `MsWaitlistEntry`; in `Program` und `MsSubject` nur Rückverweise
- `prisma/migrations/20261221070000_musikschule_warteliste` (neu): legt nur die neue Tabelle an
- `src/musikschule/warteliste-service.ts`, `warteliste-actions.ts` (neu), `src/app/(director)/warteliste/page.tsx` (neu)
- `src/components/app-shell.tsx`: Menüpunkt „Warteliste“; `src/app/globals.css`: Karten der Warteliste
- `src/app/api/backup/route.ts`, `scripts/test-desktop-runtime.mjs`: neue Tabelle bzw. Migration
- `tests/musikschule-warteliste.test.ts` (neu)

## Schülerbewertung und Zeugnisse

- `prisma/schema.prisma`: neue Tabellen `MsAssessment` (Lernstand), `MsTextModule` (Textbausteine), `MsReportCard` (Zeugnis), `MsAiSettings` (lokale KI); in `Program`, `Person` und `MsSubject` nur Rückverweise
- `prisma/migrations/20261221090000_musikschule_bewertung` (neu): legt nur neue Tabellen an
- `src/musikschule/bewertung.ts` (neu): Kriterien, Stufen, Fortschritt, Zeugnistext aus Bausteinen, Namensersetzung für die KI, Grundausstattung an Bausteinen
- `src/musikschule/bewertung-service.ts`, `bewertung-actions.ts` (neu): Lernstand, Bausteine, Zeugnis (Entwurf, Abschluss), Überarbeitung mit lokaler KI (Ollama), alles protokolliert
- `src/app/(director)/bewertung/` (neu): Übersicht, Textbausteine, KI-Einstellung, Seite je Schüler; `src/app/druck/zeugnis/[id]` (neu): Druckansicht A4
- `src/musikschule/components/rating-dots.tsx`, `person-lernstand.tsx` (neu); `src/app/(director)/roster/[id]/page.tsx`: Abschnitt „Lernstand“ in der Personenakte (eine Zeile)
- `src/components/app-shell.tsx`: Menüpunkt „Bewertung“
- `src/app/api/backup/route.ts`, `scripts/test-desktop-runtime.mjs`, `src/app/globals.css`: neue Tabellen, Migration, Gestaltung
- `tests/musikschule-bewertung.test.ts` (neu)

## Phase 5 – Steuer

- `prisma/schema.prisma`: neue Tabellen `MsExpense`, `MsReceipt` (Beleg als Datei in der Datenbank, damit er in der Sicherung steckt), `MsTrip`; in `Program` und `MsLocation` nur Rückverweise
- `prisma/migrations/20261221080000_musikschule_steuer` (neu): legt nur neue Tabellen an
- `src/musikschule/steuer.ts`, `steuer-service.ts`, `steuer-actions.ts` (neu): Ausgaben mit Beleg, Fahrtenbuch mit Vorschlägen aus dem Stundenplan, EÜR nach Zuflussprinzip, Kleinunternehmergrenze, ZIP-Export für WISO Steuer
- `src/app/(director)/steuer/` (neu): Übersicht (EÜR), Ausgaben, Fahrtenbuch; `src/app/api/musikschule/beleg/[id]` und `steuerexport/[jahr]` (neu)
- `src/components/app-shell.tsx`: Menüpunkt „Steuer“
- `src/app/api/backup/route.ts`, `scripts/test-desktop-runtime.mjs`, `src/app/globals.css`: neue Tabellen, Migration, Gestaltung
- `tests/musikschule-steuer.test.ts` (neu)

## Freie Benutzernamen

- `src/lib/auth.ts`: Benutzernamen dürfen Leerzeichen, Groß- und Kleinbuchstaben und Umlaute enthalten (2–60 Zeichen). Mehrfache Leerzeichen werden zusammengefasst, auch bei der Anmeldung.
- `src/app/login/page.tsx`, `src/app/(director)/settings/page.tsx`: Hinweis am Feld statt starrer Regel
- `tests/musikschule-benutzername.test.ts` (neu)

## Start: ältere Version wird beendet

- `scripts/musikschule-start.sh`: Läuft noch eine ältere Musikschule auf Port 3000, beendet das Startskript sie vor dem Start. So zeigt der Browser nach einem Update nicht weiter die alte Version. Ist der Port durch ein anderes Programm belegt, erscheint ein klarer Hinweis.

## Kalender einbinden

- `src/musikschule/kalender.ts` (neu): iCal lesen mit ical.js (MPL-2.0): Wiederholungen, Ausnahmen, ganztägige Termine, Zeitzone Europe/Berlin
- `src/musikschule/kalender-service.ts`, `kalender-actions.ts` (neu): iCloud privat über CalDAV mit app-spezifischem Passwort, alternativ ein iCal-Link; nur lesen, Zwischenspeicher für 10 Minuten und für den Betrieb ohne Internet
- Neue Tabelle `MsCalendarSource` (Migration `20261222120000_musikschule_kalender`, nur hinzufügend). Sie ist bewusst nicht in der Sicherung, weil sie das Passwort enthält.
- `src/app/(director)/unterricht/page.tsx`: Bereich „Kalender“; der Wochenplan zeigt Kalendertermine nach Uhrzeit zwischen den Stunden und markiert Ferien am Tag
- `scripts/test-desktop-runtime.mjs`, `src/app/globals.css`, `README.md`
- `tests/musikschule-kalender.test.ts` (neu, nur erfundene Daten)

## Wochenplan als Kalender, bearbeitbar

- `src/musikschule/components/wochen-kalender.tsx` (neu): Wochenraster mit Tagen als Spalten und Zeitachse; Ziehen mit Maus, auf iPhone/iPad nach kurzem Halten; Dialoge zum Verschieben, Absagen, Zurücknehmen und Neu-Eintragen
- `src/musikschule/kalender.ts`, `kalender-service.ts`, `kalender-actions.ts`: iCloud-Termine anlegen, ändern und löschen (CalDAV PUT/DELETE mit ETag-Prüfung); Serien: nur dieses Vorkommen (RECURRENCE-ID/EXDATE) oder die ganze Serie; Zeiten in Europe/Berlin. Nur Termin-Adressen aus dem letzten Abruf werden mit den Zugangsdaten aufgerufen.
- `src/musikschule/unterricht.ts`, `unterricht-service.ts`, `unterricht-actions.ts`: Stunde einzeln verschieben (zurück an die alte Stelle hebt die Verlegung auf), festen Termin ab einer Woche dauerhaft verschieben, festen Termin am angeklickten Tag eintragen
- `src/app/(director)/unterricht/page.tsx`: Umschalter Kalender/Liste
- Keine Änderung an der Datenbank
- Tests in `tests/musikschule-kalender.test.ts` und `tests/musikschule-unterricht.test.ts` (erfundene Daten, nachgebautes iCloud)

## Kalender-App des Macs ohne Passwort

- `scripts/mac-kalender/` (neu): kleines Hilfsprogramm (Swift, EventKit), das Termine der genannten Kalender liest, anlegt, ändert und löscht; `bauen.sh` baut es beim Start nach `~/Library/Application Support/MobileMusikschule`, nur bei geändertem Quelltext
- `scripts/musikschule-start.sh`: ruft `bauen.sh` auf; ohne Hilfsprogramm läuft die App weiter
- `src/musikschule/kalender-mac.ts` (neu), `kalender-service.ts`, `kalender-actions.ts`, `kalender.ts`: neue Kalenderart `MAC`
- `src/app/(director)/unterricht/page.tsx`, `src/musikschule/components/wochen-kalender.tsx`: Verbinden ohne Passwort, neutrale Texte statt „iCloud“
- Keine Änderung an der Datenbank
- `tests/musikschule-kalender-mac.test.ts` (neu, erfundene Daten, nachgebildetes Hilfsprogramm)

## Käufe & Verkäufe, E-Rechnungen importieren

- Neue Tabelle `MsSale` (Migration `20261227190000_musikschule_verkaeufe`) für Verkäufe: Waren (z. B. Notenhefte, Zubehör) und gebrauchte Instrumente aus der Musikschule. Bestehende Tabellen bleiben unverändert; `Program` bekommt nur die Rückverknüpfung `msSales` (keine Spalte in der Datenbank).
- Steuer, neuer Reiter „Käufe & Verkäufe“: Verkäufe erfassen und bearbeiten; Käufe sind die vorhandenen Ausgaben der Kategorien Waren, Noten, Unterrichtsmaterial und Instrumente (keine doppelte Zählung).
- EÜR und WISO-Export: Verkäufe zählen als Betriebseinnahmen, neue Datei `verkaeufe-JAHR.csv`. Warenverkauf zählt zur Kleinunternehmergrenze, der Verkauf gebrauchter Instrumente aus dem Betrieb nicht (§ 19 Abs. 2 UStG).
- `src/musikschule/e-rechnung.ts`: liest XRechnung (UBL und CII), ZUGFeRD 1 und 2 / Factur-X (PDF mit eingebetteter XML) und gespeicherte E-Mails (.eml, z. B. aus Apple Mail gezogen). Je Rechnung entsteht ein Kauf mit der Originaldatei als Beleg; doppelte Rechnungen werden erkannt. Ohne neue Bibliothek.
- Beleg-Anzeige: XML-Belege werden als reiner Text ausgeliefert.

## Fahrtenbuch und WISO Steuer

- WISO Steuer (auch auf dem Mac) kann keine Fahrtenbuch-Datei übernehmen. In der Anlage EÜR reicht die Summe der Kilometer. Das WISO-Fahrtenbuch läuft nur unter Windows und liest nur Daten aus Handy-Apps.
- Steuer → Fahrtenbuch: neuer Bereich „Für WISO Steuer“ mit der Kilometer-Summe, der Stelle in WISO und einer Übersicht je Monat, dazu „Fahrtenbuch als Datei“ (CSV, `/api/musikschule/fahrtenbuch/JAHR`).
- `src/musikschule/fahrtenbuch-import.ts` (neu): Fahrten aus CSV übernehmen (Fahrtenbuch-Apps, Excel, andere Fahrtenbücher). Spalten werden an den Überschriften erkannt, auch Kilometerstand Beginn/Ende. Privatfahrten und Arbeitswege werden ausgelassen, doppelte Fahrten nur einmal angelegt (Quelle `IMPORT`).
- `steuer-service.ts`: `importTrips`, `tripsByMonth`, `tripsCsv`; die Fahrtenbuch-Datei im WISO-Export hat jetzt eine Summenzeile, und LIESMICH nennt die einzutragenden Kilometer.
- Keine Änderung an der Datenbank.

## Gestaltung im Apple-Stil, Navigation oben

- `src/app/musikschule-apple.css` (neu, nach `globals.css` geladen): Systemschrift (SF auf Mac und iPhone), Apple-Farben, weiche Flächen mit großen Rundungen statt Rahmen, Knöpfe und Bereichs-Reiter als Segment-Steuerung, durchscheinende Leisten, helle Anmeldeseite. `globals.css` aus Band Office bleibt unverändert.
- `src/components/app-shell.tsx`: Navigation oben statt links. Die Musikschul-Bereiche (Heute, Unterricht, Abrechnung, Warteliste, Bewertung, Steuer, Personen) stehen direkt in der Leiste, alles Weitere und die Verwaltung unter „Mehr“. Inhalte nutzen die volle Fensterbreite. Auf dem iPhone bleibt die Leiste unten.
- `src/app/layout.tsx`: lädt die neue Gestaltung

## CSV-Importe robuster (Excel, Numbers)

- `src/musikschule/abrechnung.ts`: `decodeCsv` erkennt jetzt auch Mac Roman (Excel für Mac, „CSV (Trennzeichen-getrennt)“). `parseCsv` versteht die Zeile `sep=;` von Excel, Zeilenenden nur mit CR und erkennt das Trennzeichen an mehreren Zeilen. Neu `fromHeaderRow`: Titel- und Leerzeilen über der Tabelle werden übersprungen. `parseGermanDate` liest auch „2. März 2026“ und „2026/3/2“.
- Fahrten-Import: weitere Kilometer-Spalten („Strecke in km“, „Gefahrene Strecke“, jede Spalte mit „km“), Datum mit Uhrzeit oder ausgeschrieben.
- StarMoney-Import: Titelzeilen über der Kopfzeile werden übersprungen.
- Keine Änderung an der Datenbank.

## StarMoney-Adressbuch und Schüler-Import

- Abrechnung → Import aus StarMoney: Spalten des Original-Exports (44 Spalten) werden richtig erkannt: Name aus „Empfänger“ (sonst Vorname + Nachname), IBAN aus „SEPA-Konto-IBAN“, Mandat aus „Mandat-Referenz“, „Mandat-Ausstellungsdatum“ und „Mandat-Gültig“. Vorher wurden „Firma“ und „Mandat-Art“ genommen.
- `mergeImportRows`: StarMoney schreibt Konto und Mandat in getrennte Zeilen. Zeilen mit gleichem Namen werden zu einem Zahler zusammengeführt. Mehrere IBANs, mehrere gültige Mandate oder verschiedene Anschriften unter einem Namen werden nicht geraten, sondern in der Vorschau als „Unklar“ gezeigt und nicht übernommen. Ungültige Mandate werden nicht übernommen.
- Personen → Daten importieren (Schüler): erkennt das StarMoney-Adressbuch und verweist auf die Abrechnung. Pflicht sind nur noch Vor- und Nachname (auch aus einer Spalte „Name“); Klassenstufe und Gruppe sind freiwillig. Vollständige Zeilen werden übernommen, unvollständige je Zeile mit dem fehlenden Wert angezeigt. Deutsche Überschriften werden erkannt; Excel für Mac, `sep=;` und Titelzeilen gehen auch hier.
- Klassenstufe 0 bedeutet „keine Angabe“: angezeigt als „–“, beim Jahreswechsel nicht verändert. Keine Änderung an der Datenbankstruktur.
- `src/musikschule/csv.ts` (neu): CSV-Helfer ohne Server-Abhängigkeiten, auch im Browser nutzbar.
