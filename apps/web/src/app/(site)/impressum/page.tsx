import type { Metadata } from "next";
import { Suspense } from "react";
import { LegalPage } from "@/components/site/legal-page";
import { OperatorDetails, OperatorFallback } from "@/components/site/operator";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Impressum",
  description: `Anbieterkennzeichnung und Kontakt für ${APP_NAME}.`,
  alternates: { canonical: "/impressum" },
};

export default function ImpressumPage() {
  return (
    <LegalPage title="Impressum">
      <section>
        <h2>Verantwortlich für diese Website und die App</h2>
        <Suspense fallback={<OperatorFallback />}>
          <OperatorDetails />
        </Suspense>
      </section>

      <section>
        <h2>Haftungsausschluss</h2>
        <p>
          Die Inhalte dieser Website und der App wurden sorgfältig erstellt. Für Richtigkeit,
          Vollständigkeit und Aktualität wird keine Gewähr übernommen. {APP_NAME} dient der
          persönlichen Dokumentation von Ernährung, Bewegung und Körpergewicht und ersetzt keine
          ärztliche Beratung, Diagnose oder Behandlung.
        </p>
      </section>

      <section>
        <h2>Nährwertdaten</h2>
        <p>
          Ein Teil der Produktdaten stammt von{" "}
          <a href="https://world.openfoodfacts.org" rel="noopener noreferrer" target="_blank">
            Open Food Facts
          </a>
          . Die Datenbank steht unter der{" "}
          <a
            href="https://opendatacommons.org/licenses/odbl/1-0/"
            rel="noopener noreferrer"
            target="_blank"
          >
            Open Database License (ODbL)
          </a>
          , die einzelnen Inhalte unter der{" "}
          <a
            href="https://opendatacommons.org/licenses/dbcl/1-0/"
            rel="noopener noreferrer"
            target="_blank"
          >
            Database Contents License
          </a>
          . Die Angaben werden von Freiwilligen gepflegt und können unvollständig oder fehlerhaft
          sein. Massgebend ist die Deklaration auf der Verpackung.
        </p>
      </section>

      <section>
        <h2>Urheberrecht</h2>
        <p>
          Texte, Gestaltung und Software dieser Website und der App sind urheberrechtlich geschützt.
          Marken und Produktnamen Dritter gehören ihren jeweiligen Inhabern. Apple, iPhone und App
          Store sind Marken von Apple Inc.
        </p>
      </section>
    </LegalPage>
  );
}
