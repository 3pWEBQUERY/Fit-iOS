import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LegalPage } from "@/components/site/legal-page";
import { ContactEmailLink, OperatorDetails, OperatorFallback } from "@/components/site/operator";
import { APP_NAME, PRIVACY_VERSION } from "@/lib/brand";
import { displayDay, parseDay } from "@/lib/dates";

export const metadata: Metadata = {
  title: "Datenschutzerklärung",
  description: `Welche Daten ${APP_NAME} bearbeitet, wo sie gespeichert werden und welche Rechte du hast.`,
  alternates: { canonical: "/datenschutz" },
};

export default function DatenschutzPage() {
  return (
    <LegalPage
      title="Datenschutzerklärung"
      intro={`Stand: ${displayDay(parseDay(PRIVACY_VERSION))}. Diese Erklärung gilt für die iOS-App ${APP_NAME} und diese Website. Sie richtet sich nach dem Schweizer Datenschutzgesetz (nDSG) und, soweit anwendbar, der Datenschutz-Grundverordnung der EU (DSGVO).`}
    >
      <section>
        <h2>1. Verantwortliche Stelle</h2>
        <Suspense fallback={<OperatorFallback />}>
          <OperatorDetails />
        </Suspense>
      </section>

      <section>
        <h2>2. Das Wichtigste in Kürze</h2>
        <ul>
          <li>Du brauchst weder E-Mail-Adresse noch Passwort, um die App zu nutzen.</li>
          <li>Es gibt keine Werbung, kein Tracking und keine Analyse-Dienste von Dritten.</li>
          <li>Deine Daten werden nicht verkauft und nicht für Werbung weitergegeben.</li>
          <li>Daten aus Apple Health bleiben auf deinem iPhone.</li>
          <li>Du kannst alle Daten in der App exportieren und dein Konto jederzeit löschen.</li>
        </ul>
      </section>

      <section>
        <h2>3. Welche Daten wir bearbeiten</h2>
        <p>
          <strong className="text-foreground">Konto.</strong> Du kannst die App ohne Angaben
          mit einem anonymen Konto nutzen, das nur eine zufällige Kennung hat. Auf deinem Gerät
          wird dazu ein Zugangsschlüssel im Schlüsselbund gespeichert. Registrierst du dich mit
          E-Mail und Passwort, speichern wir deine E-Mail-Adresse und einen nicht umkehrbaren
          Hash deines Passworts; das Passwort selbst kennen wir nicht. Forderst du «Passwort
          vergessen» an, senden wir dir über den E-Mail-Dienst Resend einen Code zu. Nutzt du
          «Mit Apple anmelden», speichern wir die von Apple vergebene, nur für diese App gültige
          Nutzerkennung, damit du dein Konto auf einem anderen Gerät wiederfindest. Deine
          E-Mail-Adresse und deinen Namen erhalten wir von Apple nicht.
        </p>
        <p>
          <strong className="text-foreground">Profil und Ziele.</strong> Geburtsjahr, Geschlecht,
          Grösse, Aktivitätsniveau, Ziel sowie Kalorien-, Makro-, Wasser- und Gewichtsziel, sofern
          du sie angibst, und optional ein Anzeigename und ein Profilbild für die Community.
          Anzeigename und Profilbild sehen alle angemeldeten Mitglieder.
        </p>
        <p>
          <strong className="text-foreground">Gesundheitsbezogene Einträge.</strong> Was du in der
          App erfasst: Mahlzeiten mit Menge, Nährwerten, Notiz und optionalem Foto, Wasser,
          Körpergewicht, eigene Lebensmittel und Rezepte sowie Workouts mit Übungen und Sätzen.
          Diese Angaben lassen Rückschlüsse auf deine Gesundheit zu und gelten als besonders
          schützenswerte Personendaten. Wir bearbeiten sie nur mit deiner ausdrücklichen
          Einwilligung, die du im Onboarding erteilst und jederzeit durch Löschen deines Kontos
          widerrufen kannst.
        </p>
        <p>
          <strong className="text-foreground">Community.</strong> Beiträge, Bilder, Kommentare,
          «Gefällt mir»-Angaben, Teilnahmen an Challenges sowie Meldungen und Blockierungen. Beiträge
          und Kommentare sind für andere angemeldete Mitglieder zusammen mit deinem Anzeigenamen
          sichtbar. Der Fortschritt in Challenges wird aus deinen Einträgen berechnet und als Zahl
          in der Rangliste angezeigt.
        </p>
        <p>
          <strong className="text-foreground">Folgen und Storys.</strong> Wir speichern, wem du
          folgst und wer dir folgt. Andere Mitglieder sehen in deinem Profil, wie vielen Konten du
          folgst und wie viele dir folgen, sowie deine freigeschalteten Erfolge. Deine Beiträge
          erscheinen 24 Stunden lang zusätzlich als Story: bei allen, die dir folgen, und bei
          Mitgliedern, die Storys von allen anzeigen lassen. Wir speichern, welche Storys du bereits
          angesehen hast, damit sie als gesehen markiert sind; andere sehen das nicht.
        </p>
        <p>
          <strong className="text-foreground">Wettkämpfe.</strong> Forderst du ein anderes Mitglied
          heraus oder nimmst eine Herausforderung an, speichern wir die Beteiligten, die Messgrösse
          und den Zeitraum. Der Stand wird aus euren Einträgen im Zeitraum berechnet und als Zahl
          angezeigt: euch beiden und, wenn ihr dazu Beiträge teilt, auch in den Storys anderer
          Mitglieder. Die einzelnen Einträge sieht dabei niemand.
        </p>
        <p>
          <strong className="text-foreground">Push-Mitteilungen.</strong> Erlaubst du Mitteilungen,
          speichern wir die von Apple vergebene Gerätekennung (Geräte-Token) zu deinem Konto. Wir
          verwenden sie ausschliesslich, um Mitteilungen zuzustellen, etwa zu neuen Beiträgen,
          Herausforderungen oder neuen Followern. Der Versand läuft über den Apple Push Notification
          service; Apple erhält dabei das Geräte-Token und den Text der Mitteilung. Du kannst
          Mitteilungen jederzeit in der App oder in den iOS-Einstellungen abschalten.
        </p>
        <p>
          <strong className="text-foreground">Technische Daten.</strong> Zeitpunkt der letzten
          Nutzung, App-Version und Gerätetyp (User-Agent) sowie für kurze Zeit ein nicht
          umkehrbarer Hashwert deiner IP-Adresse, um Missbrauch zu begrenzen (Rate-Limit, höchstens
          24 Stunden). Die Server-Infrastruktur führt zusätzlich kurzlebige Zugriffsprotokolle.
        </p>
        <p>
          <strong className="text-foreground">Warteliste.</strong> Wenn du dich auf dieser Website
          einträgst: deine E-Mail-Adresse und der Zeitpunkt deiner Einwilligung. Wir verwenden sie
          ausschliesslich, um dich einmalig über den Start der App zu informieren, und löschen sie
          danach.
        </p>
      </section>

      <section>
        <h2>4. Daten, die dein Gerät nicht verlassen</h2>
        <p>
          Wenn du den Zugriff erlaubst, liest die App Schritte, Aktivkalorien und dein Gewicht aus
          Apple Health und kann dein Gewicht dorthin schreiben. Diese Health-Daten werden nur auf
          deinem iPhone angezeigt und nicht an unsere Server übertragen. Kamera und Fotomediathek
          nutzt die App nur, wenn du einen Barcode scannst oder ein Foto zu einem Eintrag hinzufügst.
        </p>
      </section>

      <section>
        <h2>5. Wo die Daten gespeichert werden und wer Zugriff hat</h2>
        <p>
          Die App speichert deine Einträge lokal auf dem iPhone und gleicht sie mit unserem Server
          ab. Datenbank und Bildspeicher betreiben wir bei Railway Corp. (USA) als
          Auftragsbearbeiterin; der Serverstandort ist Amsterdam (Niederlande, EU). Der Bildspeicher
          läuft auf Infrastruktur von Tigris Data, ebenfalls am Standort Amsterdam. Die Übertragung
          ist verschlüsselt (TLS), die Daten sind im Ruhezustand verschlüsselt. Bilder liegen in
          einem privaten Speicher und sind nur über kurzlebige, signierte Links abrufbar.
        </p>
        <p>
          Die Betreiberin kann im Administrationsbereich Einträge einsehen, korrigieren und löschen,
          zum Beispiel um Fehler in der Lebensmitteldatenbank zu beheben, Supportanfragen zu
          bearbeiten oder Meldungen in der Community zu prüfen. Jeder solche Zugriff und jede
          Änderung wird protokolliert (Audit-Log). Änderungen erscheinen beim nächsten Abgleich in
          deiner App.
        </p>
        <p>
          Soweit im Rahmen des Betriebs Daten in die USA gelangen können (zum Beispiel bei
          Supportfällen des Hosting-Anbieters), stützen wir uns auf Standardvertragsklauseln.
        </p>
      </section>

      <section>
        <h2>6. Open Food Facts</h2>
        <p>
          Die laufende Suche in der App durchsucht ausschliesslich unsere eigene Datenbank. Nur wenn
          du ausdrücklich «In Open Food Facts suchen» wählst oder einen Barcode scannst, den wir
          noch nicht kennen, fragt dein iPhone direkt die offene Datenbank{" "}
          <a href="https://world.openfoodfacts.org" rel="noopener noreferrer" target="_blank">
            Open Food Facts
          </a>{" "}
          ab. Dabei erfährt Open Food Facts deine IP-Adresse und den Suchbegriff oder Barcode, aber
          keine Kontodaten. Es gilt die{" "}
          <a
            href="https://world.openfoodfacts.org/privacy"
            rel="noopener noreferrer"
            target="_blank"
          >
            Datenschutzerklärung von Open Food Facts
          </a>
          . Ein ausgewähltes Produkt speichern wir als Kopie mit Quellenhinweis in unserer
          Datenbank.
        </p>
      </section>

      <section>
        <h2>7. Zwecke und Rechtsgrundlagen</h2>
        <ul>
          <li>
            Bereitstellen der App-Funktionen und der Synchronisation: Erfüllung des
            Nutzungsverhältnisses sowie deine ausdrückliche Einwilligung für gesundheitsbezogene
            Daten (Art. 6 Abs. 7 nDSG; Art. 6 Abs. 1 lit. a und b, Art. 9 Abs. 2 lit. a DSGVO).
          </li>
          <li>
            Sicherheit, Missbrauchsabwehr und Moderation der Community: überwiegendes berechtigtes
            Interesse (Art. 31 nDSG; Art. 6 Abs. 1 lit. f DSGVO).
          </li>
          <li>Warteliste: deine Einwilligung.</li>
        </ul>
        <p>Es findet keine automatisierte Einzelentscheidung und kein Profiling statt.</p>
      </section>

      <section>
        <h2>8. Aufbewahrung und Löschung</h2>
        <p>
          Wir speichern deine Daten, solange dein Konto besteht. Löschst du einen Eintrag, wird er
          zunächst als gelöscht markiert, damit die Löschung alle deine Geräte erreicht. Wenn du
          dein Konto in der App löschst, entfernen wir alle deine Daten und Bilder unwiderruflich
          aus Datenbank und Bildspeicher. In Sicherungskopien der Datenbank bleiben sie höchstens
          27 Tage erhalten, bis die Kopien turnusgemäss überschrieben werden. Einträge im Audit-Log
          enthalten nach der Kontolöschung keine Inhalte deines Kontos mehr, sondern nur die
          Tatsache des Zugriffs.
        </p>
      </section>

      <section>
        <h2>9. Deine Rechte</h2>
        <p>
          Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Bearbeitung,
          Datenherausgabe und Widerruf deiner Einwilligung. Die wichtigsten Rechte kannst du direkt
          in der App ausüben:
        </p>
        <ul>
          <li>
            <strong className="text-foreground">Auskunft und Datenherausgabe:</strong> «Profil» →
            «Daten exportieren» liefert alle deine Daten als JSON-Datei.
          </li>
          <li>
            <strong className="text-foreground">Berichtigung:</strong> Jeden Eintrag kannst du in
            der App ändern.
          </li>
          <li>
            <strong className="text-foreground">Löschung und Widerruf:</strong> «Profil» → «Konto
            löschen».
          </li>
        </ul>
        <p>
          Für alle weiteren Anliegen erreichst du uns unter{" "}
          <Suspense fallback={<span>der im Impressum genannten Adresse</span>}>
            <ContactEmailLink />
          </Suspense>
          . Du kannst dich ausserdem beim Eidgenössischen Datenschutz- und
          Öffentlichkeitsbeauftragten (EDÖB) oder bei einer Datenschutzbehörde in der EU beschweren.
        </p>
      </section>

      <section>
        <h2>10. Diese Website</h2>
        <p>
          Diese Website setzt keine Cookies zu Analyse- oder Werbezwecken ein und bindet keine
          Inhalte von Drittanbietern ein. Im Browser wird lediglich deine Wahl zwischen hellem und
          dunklem Design gespeichert. Der Administrationsbereich verwendet ein technisch notwendiges
          Sitzungs-Cookie.
        </p>
      </section>

      <section>
        <h2>11. Mindestalter</h2>
        <p>
          Die App richtet sich an Personen ab 16 Jahren. Sie ist nicht für Kinder bestimmt und nicht
          für Personen geeignet, die an einer Essstörung leiden oder gelitten haben.
        </p>
      </section>

      <section>
        <h2>12. Änderungen</h2>
        <p>
          Wenn wir diese Erklärung wesentlich ändern, informieren wir dich in der App und holen, wo
          nötig, deine Einwilligung erneut ein. Die jeweils aktuelle Fassung findest du auf dieser
          Seite. Mehr zum Anbieter steht im <Link href="/impressum">Impressum</Link>.
        </p>
      </section>
    </LegalPage>
  );
}
