# Checkliste bis zum App Store

Stand: 29. November 2026. Die Liste führt vom Repository bis zur Einreichung.
Punkte mit «offen» liessen sich in der Entwicklungsumgebung ohne Mac nicht prüfen.

## 1. Einmalige Vorbereitung

- [ ] Apple Developer Program: Team-ID in `apps/ios/Config/Local.xcconfig` eintragen (`DEVELOPMENT_TEAM = XXXXXXXXXX`). Die Datei wird nicht eingecheckt.
- [ ] App-ID `ch.3pwebquery.fit` im Developer-Portal anlegen, mit den Capabilities «HealthKit» und «Sign in with Apple».
- [ ] In Railway beim Dienst `web` prüfen: `APPLE_BUNDLE_ID` entspricht der Bundle-ID. Sonst lehnt der Server das Identity-Token ab.
- [ ] XcodeGen installieren (`brew install xcodegen`), dann `cd apps/ios && xcodegen generate`.

## 2. Bauen und testen (offen)

- [ ] `xcodebuild -project apps/ios/Fit.xcodeproj -scheme Fit -destination 'platform=iOS Simulator,name=iPhone 16' build test` läuft grün.
- [ ] Onboarding im Simulator durchspielen: Einwilligung, Körperdaten, Kalorienvorschlag, Untergrenze.
- [ ] Offline erfassen (Flugmodus), wieder verbinden: Einträge erscheinen im Admin.
- [ ] Eintrag im Admin ändern und löschen: Nach «Herunterziehen» in der App sichtbar.
- [ ] Auf einem Gerät: Barcode-Scanner (VisionKit), Kamera-Foto zu einem Eintrag, Upload sichtbar im Admin.
- [ ] Auf einem Gerät: Apple Health erlauben, Schritte und Aktivkalorien erscheinen unter «Heute»; erfasstes Gewicht landet in Health.
- [ ] «Mit Apple anmelden»: verknüpfen, App löschen, neu installieren, wiederherstellen.
- [ ] Share-Card in 9:16 und 1:1 teilen und in der Community posten.
- [ ] Melden und Blockieren: gemeldeter Beitrag erscheint im Admin unter «Meldungen», blockiertes Konto verschwindet aus dem Feed.
- [ ] Daten exportieren und Konto löschen: Konto ist im Admin weg, App startet wieder im Onboarding.
- [ ] VoiceOver, Dynamic Type bis «AX5», Dark und Light Mode, «Bewegung reduzieren» auf allen fünf Tabs.

## 3. Backend vor dem Start

- [x] Environment `staging` in Railway (Domain `web-staging-b22ac572.up.railway.app`; die App nutzt sie nur noch, wenn `Config/Local.xcconfig` sie setzt). Staging hat eine eigene Datenbank und einen eigenen Bucket; das Admin-Passwort ist beim Duplizieren von `production` übernommen worden.
- [ ] Admin-Passwort ändern (Admin → Einstellungen). Das Startpasswort steht nur in Railway unter `web` → Variables → `ADMIN_PASSWORD`.
- [ ] Admin → Einstellungen: Betreiber (Name, Postadresse) für Impressum und Datenschutzerklärung eintragen.
- [ ] Bild-Upload im Admin gegen den echten Bucket prüfen (CORS setzt der Pre-Deploy-Schritt).
- [ ] Postgres-Backups in Railway aktivieren (Dienst `Postgres` → Backups, täglicher Zeitplan).
- [ ] Eigene Domain: in Railway beim Dienst `web` hinzufügen, DNS setzen, danach `PRODUCTION_DOMAINS` in `.railway/railway.ts` und `FIT_API_BASE_URL` in `apps/ios/Config/Release.xcconfig` anpassen.
- [ ] Sobald die App im Store ist: App-Store-Link unter Admin → Einstellungen eintragen. Die Landing Page zeigt dann den Download statt der Warteliste.

## 4. App Store Connect

- [ ] App anlegen (Name, Primärsprache Deutsch, Bundle-ID, SKU).
- [ ] Datenschutzrichtlinien-URL: `https://<Domain>/datenschutz`. Support-URL: `https://<Domain>/impressum`.
- [ ] Altersfreigabe: Die App verlangt im Onboarding ein Mindestalter von 16 Jahren. Fragebogen entsprechend ausfüllen (nutzergenerierte Inhalte: ja, mit Melden und Blockieren).
- [ ] App-Datenschutz («Privacy Nutrition Label»), passend zu `Fit/Resources/PrivacyInfo.xcprivacy`:
  - Gesundheit und Fitness (Ernährung, Gewicht, Training), mit dem Konto verknüpft, Zweck «App-Funktionalität»
  - Fotos (Mahlzeiten, Beiträge), verknüpft, «App-Funktionalität»
  - Andere Nutzerinhalte (Beiträge, Kommentare), verknüpft, «App-Funktionalität»
  - Nutzer-ID (Konto-Kennung, optional Apple-ID-Kennung), verknüpft, «App-Funktionalität»
  - Kein Tracking, keine Werbung, keine Analyse durch Dritte.
- [ ] HealthKit: In den Review-Notizen erklären, dass gelesene Health-Daten das Gerät nicht verlassen und nur das in der App erfasste Gewicht geschrieben wird.
- [ ] Review-Notizen: Die App braucht kein Login (anonymes Gerätekonto). Kontolöschung unter Profil → «Konto und Daten löschen».
- [ ] Hinweis für Richtlinie 1.4.1 (Gesundheit): Die App nennt die Formel (Mifflin-St Jeor), setzt eine Untergrenze für das Kalorienziel und weist darauf hin, dass sie keine ärztliche Beratung ersetzt.
- [ ] Richtlinie 1.2 (nutzergenerierte Inhalte): Melden, Blockieren, Moderation im Admin und Kontaktadresse sind vorhanden. Moderation braucht eine Person, die Meldungen innert 24 Stunden bearbeitet.
- [ ] Open Food Facts: Quellenhinweis (ODbL) steht im Profil und in der Datenschutzerklärung.
- [ ] Screenshots für 6,9" und 6,5" (Heute, Essen, Training, Fortschritt, Community), App-Vorschau optional.
- [ ] Verschlüsselung: `ITSAppUsesNonExemptEncryption` ist `false` (nur HTTPS über Systemfunktionen).

## 5. Veröffentlichung

- [ ] Version und Build in `apps/ios/project.yml` erhöhen (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`).
- [ ] Archiv mit der Konfiguration «Release» erstellen und hochladen (Xcode → Product → Archive).
- [ ] TestFlight: interner Test mit mindestens zwei Geräten, davon eines mit kleiner Anzeige (iPhone SE).
- [ ] Nach der Freigabe: Fassung der Datenschutzerklärung bei Änderungen in `brand.ts` und `Shared.xcconfig` gemeinsam erhöhen.
