# Fit – Fitness-, Abnehm- und Gesundheits-App

Monorepo mit zwei Teilen und einem gemeinsamen Backend:

- `apps/web` – Next.js: Landing Page (`/`), Admin (`/admin`), REST-API (`/api/v1`). Läuft auf Railway.
- `apps/ios` – native iOS-App (SwiftUI, iOS 17+), offline-fähig, synchronisiert mit der API.
- `content/` – Übungsbibliothek und Guides als JSON. Quelle für den Erstimport ins Backend **und** für den Offline-Start der iOS-App.
- `.railway/railway.ts` – Infrastruktur (Railway IaC).

«Fit» ist ein Arbeitsname. Umbenennen: `apps/web/src/lib/brand.ts`, `apps/ios/Config/Shared.xcconfig` (Anzeigename) und `apps/ios/project.yml` (Bundle-ID).

## Grundsätze

- Quelle der Wahrheit ist Railway Postgres. SwiftData ist nur Cache und Offline-Puffer.
- Kein Platzhalter-Code, keine TODOs, keine Mock-Daten in Produktionspfaden. Beispieldaten nur über `prisma/seed.ts`.
- UI, Texte und Seed-Daten auf Deutsch in Schweizer Schreibweise («ss», nie «ß», Guillemets «…»).
- Keine bezahlten Dritt-APIs, keine externen Auth-, Analytics- oder Food-Dienste. Erlaubt: Railway, Apple-Frameworks, Open Source. In der iOS-App keine Drittanbieter-Pakete. Ausnahme auf Wunsch der Betreiberin: E-Mail-Versand für «Passwort vergessen» über Resend.
- Secrets nie ins Repo. `apps/web/.env.example` aktuell halten.
- Vor dem Verwenden von Framework-APIs die aktuelle Doku lesen: Next.js liegt in `apps/web/node_modules/next/dist/docs/`, Railway unter `https://docs.railway.com/<slug>.md`.

## Befehle

Alle Befehle aus dem Repository-Root, sofern nicht anders angegeben.

| Zweck | Befehl |
| --- | --- |
| Abhängigkeiten | `pnpm install` |
| Entwicklung | `pnpm dev` (und `pnpm --filter web dev:s3` für den lokalen S3-Emulator) |
| Typecheck | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Unit-/Integrationstests | `pnpm test` (Vitest, braucht Postgres, siehe unten) |
| E2E-Tests | `pnpm test:e2e` (Playwright, baut die App, startet sie und den S3-Emulator selbst; mit `PLAYWRIGHT_CHROMIUM_PATH` lässt sich ein vorhandenes Chromium nutzen) |
| Build | `pnpm build` |
| Migration anlegen | `pnpm db:migrate -- --name <name>` |
| Beispieldaten | `pnpm db:seed` |
| Railway-Plan | `railway config plan` / `railway config apply` |
| iOS-Projekt erzeugen | `cd apps/ios && xcodegen generate` |
| iOS-Kern testen (ohne Xcode, auch Linux) | `cd apps/ios && swift test` |
| iOS bauen und testen | `xcodebuild -project apps/ios/Fit.xcodeproj -scheme Fit -destination 'platform=iOS Simulator,name=iPhone 16' build test` |

### Lokale Datenbank

Tests und Entwicklung erwarten Postgres 16 mit den Datenbanken `fit_dev`, `fit_test` (Vitest) und `fit_e2e` (Playwright) (Standard: `127.0.0.1:5433`, Benutzer `postgres`, ohne Passwort). `DATABASE_URL` steht in `apps/web/.env`, die Test-Datenbank in `TEST_DATABASE_URL` (Standard siehe `apps/web/tests/support/test-env.ts`). Die Erweiterung `pg_trgm` muss installierbar sein.

## Web-Stack

- Next.js 16 (App Router, TypeScript strict, Turbopack) mit `cacheComponents` und `partialPrefetching`. Middleware heisst in Next 16 `proxy.ts`.
  - Alles, was Cookies, Header oder die Datenbank liest, liegt hinter einer `<Suspense>`-Grenze (in der Regel `loading.tsx`).
  - Dynamische GET-Route-Handler ohne Request-Zugriff rufen zuerst `await connection()` auf.
- Tailwind CSS 4, shadcn/ui (Stil `radix-nova`, Komponenten in `src/components/ui`), Systemschrift (SF Pro auf Apple-Geräten), keine Webfonts.
- Prisma 7 mit `@prisma/adapter-pg`. Der Client wird nach `src/generated/prisma` generiert (nicht eingecheckt). `prisma.config.ts` lädt `.env` selbst. Die Version ist auf 7.10.1 fixiert, weil das npm-Tag `latest` von `prisma` auf einen 8.0-Release-Candidate zeigt.
- Zod 4 für jede Eingabe (API, Server Actions, Umgebungsvariablen in `src/lib/env.ts`).
- pnpm-Workspace; `prisma` und `tsx` sind bewusst `dependencies`, weil der Pre-Deploy-Schritt sie im Laufzeit-Image braucht.

## Architekturentscheide

### Datenmodell und Sync

- Jede synchronisierte Tabelle hat `id` (UUID vom Client), `userId`, `createdAt`, `updatedAt`, `deletedAt` (Soft Delete) und `rev`.
- Ein Postgres-Trigger (`sync_touch`, Migration `sync_rev_and_search`) setzt bei jedem INSERT/UPDATE `rev = nextval('sync_rev_seq')` und `updatedAt = now()`. Damit vergibt immer der Server `updatedAt`, egal ob API, Admin oder Skript schreibt. Neue synchronisierte Tabellen müssen den Trigger in ihrer Migration erhalten.
- `GET /api/v1/sync/pull?cursor=` liefert alle Zeilen mit `rev > cursor` (inkl. Admin-Änderungen und Löschungen als Tombstones). Der Cursor ist die höchste gelieferte `rev`.
- Damit kein Schreibvorgang «unter dem Cursor durchrutscht», nehmen alle Schreiber (Push, Admin) in ihrer Transaktion einen Advisory Lock pro Nutzer, der Pull denselben Lock geteilt (`src/lib/sync/lock.ts`).
- Konflikte: Last-Write-Wins pro Datensatz nach Eingang beim Server. Ausnahme: Löschungen gewinnen. Ein Upsert auf eine gelöschte Zeile wird abgelehnt und der Client erhält den Tombstone.
- `FoodEntry` speichert einen Nährwert-Snapshot für die erfasste Menge (nicht pro 100 g). Ändert der Admin nur die Gramm, wird skaliert; ändert er das Lebensmittel, wird aus dessen 100-g-Werten neu berechnet (`src/lib/nutrition.ts`).
- `Food`: `CUSTOM` gehört einer Person (`userId`), `ADMIN` und `OFF` sind global (`userId = NULL`). OFF-Snapshots haben eine deterministische ID (UUIDv5 aus dem Barcode), damit App und Server ohne Abgleich dieselbe Zeile treffen.
- HealthKit-Rohdaten verlassen das Gerät nie. Challenges werden deshalb serverseitig aus synchronisierten Daten berechnet (Tracking-Tage, Wasserziel-Tage, Workouts, Trainingsvolumen).
- Kalendertage (`date`) sind zeitzonenlose `DATE`-Spalten; die API überträgt sie als `YYYY-MM-DD`.

### Auth

- App, drei Wege zu einem Konto, alle liefern ein Bearer-Token (Keychain):
  - anonym: `POST /api/v1/auth/device`;
  - E-Mail und Passwort: `POST /api/v1/auth/register` und `/auth/login` (`src/lib/auth/user-accounts.ts`, argon2id, Sperre nach 5 Fehlversuchen pro Konto). Mit Token hängt `register` die Zugangsdaten an das bestehende anonyme Konto;
  - «Mit Apple anmelden»: `POST /api/v1/auth/apple`, Identity-Token gegen Apples JWKS geprüft (`jose`). Ohne Token meldet der Endpunkt an oder legt ein Konto an, mit Token verknüpft er oder stellt wieder her.
- «Passwort vergessen»: `/auth/password/forgot` sendet einen sechsstelligen Code (15 Minuten gültig, nur als Hash gespeichert, 5 Versuche), `/auth/password/reset` setzt das Passwort und beendet alle Sitzungen. Versand über die HTTPS-API von Resend (`src/lib/mail.ts`, Variablen `RESEND_API_KEY` und `MAIL_FROM`), weil Railway ausgehendes SMTP unterhalb des Pro-Plans sperrt. Ohne diese Variablen antwortet `forgot` mit 503 `mail_unavailable`.
- E-Mail und Passwort sind nie Teil des Sync; das Profil liefert `email` und `hasPassword` nur lesend.
- Admin: E-Mail und Passwort, argon2id (`@node-rs/argon2`), httpOnly-Cookie, Login-Rate-Limit.
- Das Konto aus `ADMIN_EMAIL`/`ADMIN_PASSWORD` gleicht der Pre-Deploy-Schritt ab (`src/lib/auth/bootstrap-admin.ts`): fehlt es, wird es angelegt; wurde `ADMIN_PASSWORD` in Railway geändert, gilt nach dem nächsten Deployment das neue Passwort (Sitzungen und Anmeldesperre werden aufgehoben). Bei unveränderter Variable bleibt ein im Admin geändertes Passwort bestehen. `AdminUser.envPasswordHash` merkt sich den zuletzt übernommenen Wert.
- Beide Sitzungsarten liegen in `Session`; gespeichert wird nur der SHA-256-Hash des Tokens.
- Rate-Limits liegen in Postgres (`RateLimit`), damit sie über Neustarts und Replikate hinweg gelten.

### Community: Folgen, Stories, Erfolge, Wettkämpfe, Push

- Folgen (`Follow`, `src/lib/social.ts`): `PUT/DELETE /users/{id}/follow`, Profil `/users/{id}`, Suche `/users/search` (nach Anzeigename), `/me/following`, `/me/followers`. Blockieren beendet gegenseitiges Folgen und offene Herausforderungen.
- Stories sind kein eigenes Modell, sondern eine Sicht auf sichtbare Beiträge der letzten 24 Stunden (`src/lib/stories.ts`): eine Gruppe pro Konto, Beiträge mit `duelId` gemeinsam für beide Teilnehmenden (zwei Profilbilder). `User.storyScope` (`FOLLOWING`/`EVERYONE`) bestimmt den Umfang, `StoryView` merkt «gesehen».
- Erfolge: Die App erkennt sie aus ihren Daten (`AchievementCatalog`, `AchievementEvaluator` im Kern) und synchronisiert sie als Entität `achievement` (ein Erfolg pro Konto und Schlüssel; derselbe Schlüssel unter anderer ID erhält `deleted`). Löscht der Admin einen Erfolg, behält die App die Zeile als Merker (`AchievementRecord.revoked`), damit er nicht sofort neu entsteht. Neue Erfolge brauchen keinen Server-Release: Unbekannte Schlüssel werden gespeichert und in älteren Apps übergangen.
- Wettkämpfe zu zweit (`Duel`, `src/lib/duels.ts`): einladen, annehmen, ablehnen, zurückziehen. Der Stand wird wie bei Challenges serverseitig aus synchronisierten Daten berechnet; «beendet» ergibt sich aus Status und Enddatum. `today` kommt von der App und darf höchstens einen Tag vom Serverdatum abweichen.
- Push (`src/lib/push/*`): Die App meldet ihr Gerätetoken über `PUT /push/device` (`sandbox`/`production`). Versand direkt an APNs über HTTP/2 mit Provider-Token (`APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, Topic = `APPLE_BUNDLE_ID`), ohne Drittanbieter; ohne diese Variablen wird nichts gesendet. Mitteilungen: neuer Beitrag (an Follower bzw. Konten mit `pushScope = EVERYONE`), Herausforderung, angenommener Wettkampf, neuer Follower. Der Versand läuft nach der Antwort im Prozess, ohne Warteschlange.
- Profilbild: `User.avatarId` im Profil-Sync, Upload-Zweck `avatar`.

### Bilder

- Der Bucket ist privat. Upload: `POST /uploads/presign` → presigned PUT (Content-Type und Content-Length signiert, nur JPEG/PNG/WebP/HEIC, max. 10 MB) → Client lädt direkt hoch → `POST /uploads/confirm` prüft Grösse und Dateisignatur und setzt `Media.status = READY`.
- Auslieferung: `/api/media/[id]` prüft die Berechtigung und leitet per 302 auf eine presigned GET-URL (5 Minuten gültig).
- Der Admin lädt aus dem Browser direkt in den Bucket; die nötige CORS-Regel setzt der Pre-Deploy-Schritt.
- Lokal und in Tests ersetzt `tests/support/s3-emulator.ts` den Bucket (Path-Style, `S3_FORCE_PATH_STYLE=true`).

### Admin

- Jede Admin-Mutation läuft über `adminMutation()` (`src/lib/admin/action.ts`): Sitzung prüfen, Transaktion öffnen, Sync-Sperre nehmen, schreiben und `AuditLog` in derselben Transaktion füllen. Lesezugriffe auf Personendaten (Detailseiten, Export) protokolliert `auditView()`.
- Die meisten Bereiche sind Ressourcen-Definitionen in `src/lib/admin/resources/*.tsx` (Spalten, Filter, Sortierung, Formularfelder, `toData`). Die generischen Seiten `/admin/[resource]`, `/[id]` und `/new` sowie `saveResource`/`deleteResource`/`restoreResource` (`resource-actions.ts`) arbeiten für alle. Ein neuer Bereich ist eine neue Definition plus ein Eintrag in `resources/index.ts`.
- Eigene Seiten haben nur Dashboard, Nutzerdetail (`/admin/users/[id]`) und Einstellungen. Zutaten und Sätze haben eigene Actions in `nested-actions.ts`.
- Listen sind serverseitig gefiltert, sortiert und paginiert; der Zustand steht in der URL (GET-Formular, funktioniert ohne JavaScript). Filter heissen `f_<name>`.
- Formularfelder sind serialisierbare Deskriptoren; das Zod-Schema entsteht daraus in `resources/engine.ts`. Fachliche Fehler wirft `toData` als `FieldError`.
- `src/proxy.ts` leitet ohne Cookie nur optimistisch um. Die echte Prüfung ist `requireAdmin()` in jeder Seite und jeder Action.
- Next.js 16 behält die vorherige Route kurz versteckt im DOM. Playwright-Tests warten deshalb auf sichtbare Inhalte und nach `goto` auf `networkidle`, bevor sie mit Client-Komponenten interagieren.

### iOS-App

- Das Xcode-Projekt entsteht aus `apps/ios/project.yml` (XcodeGen) und ist nicht eingecheckt. Verlangt Xcode 16 oder neuer; Sprachmodus Swift 5.
- Konfiguration über `Config/*.xcconfig` → `Info.plist` → `AppConfig`: `FIT_API_BASE_URL` (Debug und Release = production; staging nur über `Local.xcconfig`), `FIT_CONTACT_EMAIL` (auch im User-Agent für Open Food Facts), `FIT_PRIVACY_VERSION` (muss zu `PRIVACY_VERSION` in `brand.ts` passen). Persönliches wie `DEVELOPMENT_TEAM` gehört in `Config/Local.xcconfig` (nicht eingecheckt).
- Zwei Schichten:
  - Kern ohne Apple-UI-Frameworks: `Fit/Models/Domain`, `Fit/Models/Sync`, `Fit/Services/Core` (Nährwerte, Kalorienziel, `Day`, UUIDv5, `APIClient`, `SyncEngine`, `OpenFoodFactsService`, Auswertungen, Markdown). `apps/ios/Package.swift` baut genau diese Ordner als `FitCore`, damit `swift test` sie ohne Xcode prüft. Dateien dort importieren nur Foundation.
  - Plattform: `Fit/Models/Store` (SwiftData), `Fit/Services/Platform` (LocalStore, SyncCoordinator, Keychain, HealthKit, Bilder), `Fit/ViewModels`, `Fit/Views`, `Fit/App`.
- `.github/workflows/ios.yml` baut die App bei jedem Push unter `apps/ios/**` auf einem macOS-Runner und führt die Tests im Simulator aus. Als Test-Host zeigt `FitApp` nichts an und startet keinen Abgleich.
- Ansichten, die eine SwiftData-Zeile über eine Navigation hinweg halten, prüfen `isRemoved`, bevor sie Felder lesen. Eingabefelder werden mit `Format.input` vorbelegt (kein Tausendertrennzeichen, zwei Nachkommastellen).
- SwiftData-Abfragen (`#Predicate`) bleiben schlicht: Gleichheit und `!= nil`. Was SQLite nicht übersetzen kann (z. B. Textsuche über ein optionales Feld mit `??`), wirft eine Objective-C-Ausnahme, die `try?` nicht fängt und die App beendet. Solche Filter laufen in Swift (`LocalStore.searchFoods`).
- `FitTests/Platform` läuft nur unter Xcode und prüft die Plattformschicht gegen echtes SwiftData: Suche, Outbox, Abgleich über `LocalStore` und das Rendern der Hauptansichten samt ihren `@Query`-Abfragen. Neue Abfragen bekommen dort einen Test.
- Tests liegen in `FitTests/Core` und laufen in beiden Welten (`#if canImport(Fit)`); Fixtures in `FitTests/Fixtures` sind aufgezeichnete Antworten von Open Food Facts.
- Sync: Jede lokale Änderung ruft `store.markChanged(entity, id:)` bzw. `markDeleted` (Outbox) und danach `sync.localDataChanged()`. `SyncEngine` sendet die Outbox, holt dann alles ab dem Cursor und überschreibt lokale Zeilen nur, wenn für sie nichts mehr in der Outbox steht. Tombstones vom Server löschen lokal.
- `SyncEngine`, `SyncLocalStore` und `LocalStore` sind `@MainActor`, weil sie den `mainContext` von SwiftData benutzen.
- `RootView` zeigt ohne Konto die Startseite (`WelcomeView`, Hero-Bild `WelcomeHero` im Asset-Katalog): Konto erstellen, mit Apple fortfahren, anmelden oder ohne Konto ausprobieren. Nach Registrierung oder Anmeldung übernimmt `SyncCoordinator.adoptAccount` Token und Profil; `signOut` meldet ab und entfernt die Daten vom Gerät.
- Fotos auf Startseite und im Onboarding (`WelcomeHero`, `Onboarding…` im Asset-Katalog, ein Foto pro Schritt) sind mit Higgsfield aus einem Referenzfoto erzeugt. Sie zeigen eine reale Person, die der Verwendung zugestimmt hat; neue Motive nur mit ihr oder mit einer erfundenen Person. Bildwirkung: echtes Fotolicht, gedeckte Farben, kein Neon.
- Das anonyme Gerätekonto entsteht erst nach der Einwilligung im Onboarding. Antwortet der Server mit 401 oder fehlt das Token zu vorhandenen Kontodaten (Geräte-Backup), entfernt `SyncCoordinator` die lokalen Daten und zeigt einen Hinweis; nichts wird in ein neues Konto hochgeladen (Löschungen gewinnen). Ein nur vorübergehend gesperrter Schlüsselbund (`KeychainStore.lookup() == .unavailable`) löst das nicht aus.
- Fotos werden zuerst lokal abgelegt (`pendingImageFile`) und beim nächsten Abgleich über presign → PUT → confirm hochgeladen.
- Open Food Facts wird nie beim Tippen abgefragt, nur nach «In Open Food Facts suchen» (höchstens 10 Suchen pro Minute) und beim Barcode-Scan. Die Volltextsuche (`search.openfoodfacts.org`) liefert oft keine Nährwerte und Marken nur als Schlagwort («xx:k-classic»); `OpenFoodFactsService.search` ergänzt deshalb jeden Treffer über `/api/v2/product/{barcode}` (10 Treffer pro Suche, höchstens 90 Produktabfragen pro Minute). `/api/v2/search` und `cgi/search.pl` antworteten beim Bau wiederholt mit 503 und werden nicht benutzt. Gespeicherte OFF-Snapshots ohne Nährwerte oder mit Schlagwort-Marke frischt die App beim Antippen auf (`FoodSearchViewModel.adoptRefreshing`). Übernommene Treffer gehen als OFF-Snapshot über die Outbox (Entität `food`) an den Server.
- Apple Health wird beim Start und bei der Rückkehr in den Vordergrund gelesen, danach laufend: `HKObserverQuery` meldet neue Werte, und solange «Heute» sichtbar ist, liest die App alle 30 Sekunden nach. Scheitert eine Abfrage (z. B. gesperrtes Gerät), bleibt der letzte Wert stehen. Schritte, die das iPhone selbst zählt, schreibt iOS mit einigen Minuten Verzug nach Health.
- HealthKit-Werte bleiben im Speicher von `HealthKitService` und werden weder in SwiftData noch an den Server geschrieben. Ausnahme: Ein in der App erfasstes Gewicht wird auf Wunsch nach Health geschrieben.
- «Heute» zeigt oben die Story-Leiste (`StoryRail`, `Fit/Views/Social`) und die Tagesgrafik (`DailyFlowerCard`: sieben Blütenblätter für Kalorien, Protein, Wasser, Schritte, Training, Aktivkalorien, Schlaf; Werte aus `DailyMetrics`). Schritte, Aktivkalorien und Schlaf kommen nur aus Apple Health und bleiben auf dem Gerät. iOS verrät nicht, ob Lesen erlaubt wurde: Die Grafik unterscheidet deshalb «Apple Health nicht verbunden» (Schalter in der App aus, `DailyMetric.Note.healthOff`) von «keine Daten» (`noData`). Liefert Health Schritte, aber keine Aktivkalorien (z. B. ohne Apple Watch), schätzt `ActiveEnergyEstimator` sie aus Schritten, Gewicht und Grösse und kennzeichnet den Wert als geschätzt. Der Schalter `healthKitEnabled` gehört zum Gerät und übersteht Abmelden und Kontowechsel.
- Erfolge prüft `AchievementCenter` nach jeder lokalen Änderung (`SyncCoordinator.onLocalChange`); gefeiert wird mit `CelebrationOverlay` (Konfetti, Plakette, Teilen). Nach einem Abgleich (`onSynced`) wird still freigeschaltet.
- Mitteilungen: `PushService` fragt erst beim ersten Folgen oder beim Umstellen im Profil nach der Erlaubnis, nie beim Start. `PushAppDelegate` reicht das Gerätetoken weiter. Das Entitlement `aps-environment` steht auf `development`; Xcode setzt es beim Archivieren für TestFlight und App Store auf `production`.
- `content/exercises.json` und `content/guides.json` sind als Ressourcen eingebunden und füllen die Bibliothek beim ersten Start; danach gewinnt der Stand vom Server.
- Farben kommen aus `Assets.xcassets` (`AccentColor`, `MacroProtein`, `MacroCarbs`, `MacroFat`, `Water`, `Petal…` für die Tagesgrafik), jeweils hell und dunkel.

### Railway

- Ein Projekt `fit` mit den Environments `production` und `staging`, je ein Service `web`, Postgres und Bucket `media`. Region EU West (`europe-west4-drams3a`), Bucket-Region `ams`.
- Variablen nur über Variable References (siehe `.railway/railway.ts`). `ADMIN_PASSWORD` ist in Railway gesetzt (`preserve()`), nie im Repo.
- Build `pnpm --filter web build`, Start `pnpm --filter web start`, Pre-Deploy `pnpm --filter web predeploy` (= `prisma migrate deploy` + `scripts/predeploy.ts`: Admin-Konto abgleichen, Bibliotheks-Import falls leer, Kontakt-Einstellung, Bucket-CORS).
- `production` und `staging` haben getrennte Datenbanken. Die App spricht in allen Builds mit `production`, damit Inhalte nur einmal im Admin gepflegt werden; `staging` dient nur noch dem Prüfen neuer Server-Stände (Rauchtests) und lässt sich für einen Build über `Config/Local.xcconfig` wählen. Der Admin zeigt die Umgebung als Abzeichen (`RAILWAY_ENVIRONMENT_NAME`, `src/lib/environment.ts`), die App im Profil unter «Server» (`FIT_ENVIRONMENT`).
- Watch-Patterns am Dienst `web`: Nur Änderungen unter `apps/web/**`, `content/**` und an den pnpm-Dateien lösen ein Deployment aus.
- Healthcheck `/api/health` (200 nur bei erreichbarer Datenbank; Bucket-Status wird mitgeliefert).
- Railway liest `.railway/` nicht beim Deploy; Änderungen wirken erst nach `railway config apply`.
- Der Pre-Deploy-Schritt räumt zusätzlich verwaiste Uploads, Sitzungen, die seit über 30 Tagen abgelaufen oder widerrufen sind, und «gesehen»-Einträge alter Stories auf.

## Konventionen

- Dateinamen in `kebab-case`, React-Komponenten in `PascalCase`, keine Default-Exports ausser dort, wo Next.js sie verlangt.
- Server-only-Logik in `src/lib/**`; Route-Handler und Server Actions bleiben dünn.
- API-Antworten: Erfolg als JSON-Objekt, Fehler als `{ "error": { "code": "…", "message": "…" } }` mit passendem Statuscode. `BigInt` (`rev`) wird als String übertragen.
- Commits auf Deutsch im Imperativ, eine Phase pro Commit-Gruppe.
- iOS: Ordner `Models`, `Views`, `ViewModels`, `Services`, `Resources`; `@Observable`, async/await, MVVM; SwiftData-Models speichern Fremdschlüssel als `UUID` (keine `@Relationship`), damit Sync-Reihenfolgen keine Rolle spielen.
