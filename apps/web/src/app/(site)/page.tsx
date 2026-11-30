import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  Barcode,
  ChartNoAxesCombined,
  CloudOff,
  Dumbbell,
  Droplets,
  ShieldCheck,
  Target,
  Users,
} from "lucide-react";
import { DownloadPanel, DownloadPanelFallback } from "@/components/site/download-section";
import {
  FoodScreen,
  PhoneFrame,
  ProgressScreen,
  TodayScreen,
  TrainingScreen,
} from "@/components/site/phone";
import { Button } from "@/components/ui/button";
import { APP_DESCRIPTION, APP_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

const FEATURES = [
  {
    icon: Target,
    title: "Heute auf einen Blick",
    text: "Der Kalorien-Ring zeigt, was übrig ist. Darunter Protein, Kohlenhydrate und Fett, auf Wunsch mit Zucker, Ballaststoffen und gesättigten Fetten.",
  },
  {
    icon: Barcode,
    title: "Essen in Sekunden erfasst",
    text: "Barcode scannen, suchen oder eigenes Rezept wählen. Gramm eingeben, fertig: Die Makros rechnet die App. Ein Foto pro Eintrag hilft beim Erinnern.",
  },
  {
    icon: Droplets,
    title: "Wasser mit einem Tipp",
    text: "+250 ml oder +500 ml antippen und das Tagesziel füllt sich. Wenn es erreicht ist, spürst du es am iPhone.",
  },
  {
    icon: Dumbbell,
    title: "Training ohne Zettel",
    text: "Workouts aus über 40 Übungen zusammenstellen, Sätze, Wiederholungen und Gewicht loggen. Der Pausen-Timer läuft mit.",
  },
  {
    icon: ChartNoAxesCombined,
    title: "Fortschritt, der motiviert",
    text: "Gewichtsverlauf, Kalorienbilanz, Makro-Verteilung und Trainingsvolumen als klare Diagramme. Dazu deine Tracking-Serie.",
  },
  {
    icon: Users,
    title: "Gemeinsam dranbleiben",
    text: "Teile Erfolge als schöne Karte, nimm an Challenges teil und feuere andere an. Melden und Blockieren sind immer einen Tipp entfernt.",
  },
] as const;

const PRINCIPLES = [
  {
    icon: CloudOff,
    title: "Funktioniert offline",
    text: "Alles lässt sich ohne Netz erfassen. Sobald du wieder online bist, gleicht die App automatisch ab.",
  },
  {
    icon: ShieldCheck,
    title: "Deine Daten bleiben deine",
    text: "Keine Werbung, kein Tracking, keine Weitergabe. Export und Löschung sind direkt in der App möglich. Apple-Health-Daten verlassen dein iPhone nie.",
  },
] as const;

const FAQ = [
  {
    question: `Was kostet ${APP_NAME}?`,
    answer: `${APP_NAME} ist kostenlos und zeigt keine Werbung. Es gibt keine versteckten Abos.`,
  },
  {
    question: "Brauche ich ein Konto?",
    answer:
      "Nein. Beim ersten Start entsteht ein anonymes Konto ohne E-Mail-Adresse und ohne Passwort. Wenn du deine Daten sichern oder auf ein neues iPhone mitnehmen willst, kannst du freiwillig «Mit Apple anmelden» nutzen.",
  },
  {
    question: "Woher kommen die Nährwerte?",
    answer:
      "Aus drei Quellen: einer gepflegten eigenen Datenbank, deinen selbst angelegten Lebensmitteln und Rezepten sowie der offenen Datenbank Open Food Facts. Produkte von Open Food Facts sind in der App als solche gekennzeichnet.",
  },
  {
    question: "Funktioniert die App ohne Internet?",
    answer:
      "Ja. Du kannst Essen, Wasser, Gewicht und Workouts jederzeit offline erfassen. Nur die Suche in Open Food Facts und die Community brauchen eine Verbindung.",
  },
  {
    question: "Welche Daten liest die App aus Apple Health?",
    answer:
      "Wenn du es erlaubst, liest die App Schritte, Aktivkalorien und dein Gewicht und kann dein Gewicht in Apple Health schreiben. Diese Daten bleiben auf deinem Gerät und werden nicht an unsere Server übertragen.",
  },
  {
    question: "Wo werden meine Daten gespeichert?",
    answer:
      "Auf deinem iPhone und, für die Synchronisation, in einer Datenbank in der EU (Niederlande). Ernährungs- und Gewichtsdaten sind besonders schützenswert; wir fragen deshalb im Onboarding ausdrücklich nach deiner Einwilligung.",
  },
  {
    question: "Wie lösche ich mein Konto?",
    answer:
      "In der App unter «Profil» und dann «Konto löschen». Dabei werden alle deine Daten und Bilder unwiderruflich entfernt. Vorher kannst du am gleichen Ort alles als Datei exportieren.",
  },
  {
    question: "Ersetzt die App eine Ernährungsberatung?",
    answer:
      "Nein. Die App schlägt ein Kalorienziel nach der Mifflin-St-Jeor-Formel vor und unterschreitet dabei nie eine sichere Untergrenze. Das ist keine medizinische Beratung. Bei Vorerkrankungen, in der Schwangerschaft oder bei einer Essstörung in der Vorgeschichte sprich bitte mit einer Fachperson.",
  },
] as const;

function SectionHeading({
  eyebrow,
  title,
  text,
}: {
  eyebrow: string;
  title: string;
  text?: string;
}) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-medium text-brand-text">{eyebrow}</p>
      <h2 className="mt-2 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {text ? <p className="mt-4 text-pretty text-lg text-muted-foreground">{text}</p> : null}
    </div>
  );
}

export default function LandingPage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: APP_NAME,
        description: APP_DESCRIPTION,
        applicationCategory: "HealthApplication",
        operatingSystem: "iOS 17 oder neuer",
        inLanguage: "de-CH",
        offers: { "@type": "Offer", price: "0", priceCurrency: "CHF" },
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-40 h-[640px] bg-[radial-gradient(60%_60%_at_70%_40%,color-mix(in_oklch,var(--brand)_32%,transparent),transparent_70%),radial-gradient(40%_40%_at_25%_30%,color-mix(in_oklch,var(--brand-hot)_18%,transparent),transparent_70%)]"
        />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-16 md:grid-cols-[1.1fr_0.9fr] md:pb-28 md:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-sm text-muted-foreground">
              <span className="size-1.5 rounded-full bg-brand" aria-hidden="true" />
              Für iPhone · iOS 17 oder neuer
            </p>
            <h1 className="mt-6 text-balance text-5xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
              Essen, Training und Fortschritt.{" "}
              <span className="bg-gradient-to-r from-brand via-brand-hot to-brand-warm bg-clip-text text-transparent">
                An einem Ort.
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-pretty text-lg leading-relaxed text-muted-foreground">
              {APP_NAME} zählt Kalorien und Makros, behält dein Wasser im Blick, protokolliert dein
              Training und zeigt dir, wie weit du schon gekommen bist. Schnell, klar und auch ohne
              Internet.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild className="h-12 rounded-full px-6 text-base">
                <Link href="#download">App holen</Link>
              </Button>
              <Button asChild variant="outline" className="h-12 rounded-full px-6 text-base">
                <Link href="#funktionen">Funktionen ansehen</Link>
              </Button>
            </div>
            <dl className="mt-10 grid max-w-md grid-cols-3 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Preis</dt>
                <dd className="mt-1 font-medium">Kostenlos</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Werbung</dt>
                <dd className="mt-1 font-medium">Keine</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Konto</dt>
                <dd className="mt-1 font-medium">Nicht nötig</dd>
              </div>
            </dl>
          </div>
          <div className="flex justify-center md:justify-end">
            <PhoneFrame
              label={`Der Bildschirm «Heute» in ${APP_NAME}: Kalorien-Ring mit 1512 von 2100 Kilokalorien, Makro-Balken und Wasser-Tracker.`}
              className="md:rotate-2"
            >
              <TodayScreen />
            </PhoneFrame>
          </div>
        </div>
      </section>

      {/* Funktionen */}
      <section id="funktionen" className="scroll-mt-20 border-t border-border/60 py-20 md:py-28">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading
            eyebrow="Funktionen"
            title="Alles, was du brauchst. Nichts, was ablenkt."
            text="Fünf Bereiche, die zusammenarbeiten: Was du isst, wie du trainierst und was sich verändert."
          />
          <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="rounded-3xl border border-border bg-card p-6">
                <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-brand-text">
                  <feature.icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 text-lg font-semibold tracking-tight">{feature.title}</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">{feature.text}</p>
              </li>
            ))}
          </ul>
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {PRINCIPLES.map((principle) => (
              <li
                key={principle.title}
                className="flex gap-4 rounded-3xl border border-border bg-gradient-to-br from-primary/10 to-transparent p-6"
              >
                <principle.icon className="mt-1 size-6 shrink-0 text-brand-text" aria-hidden="true" />
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">{principle.title}</h3>
                  <p className="mt-2 leading-relaxed text-muted-foreground">{principle.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Einblicke */}
      <section id="einblicke" className="scroll-mt-20 border-t border-border/60 py-20 md:py-28">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading
            eyebrow="Einblicke"
            title="So sieht dein Tag in der App aus"
            text="Vom Frühstück über das Workout bis zur Wochenbilanz."
          />
        </div>
        <div
          className="mt-14 flex snap-x snap-mandatory gap-6 overflow-x-auto px-5 pb-6 [scrollbar-width:thin] lg:justify-center"
          tabIndex={0}
          role="region"
          aria-label="Bildschirme der App, horizontal scrollbar"
        >
          {[
            {
              caption: "Heute",
              label: "Bildschirm «Heute» mit Kalorien-Ring, Makros und Wasser.",
              screen: <TodayScreen />,
            },
            {
              caption: "Essen",
              label:
                "Bildschirm «Essen» mit Suche, Barcode-Scanner und den Mahlzeiten Frühstück und Mittagessen.",
              screen: <FoodScreen />,
            },
            {
              caption: "Training",
              label: "Bildschirm «Training» mit einem laufenden Workout, Sätzen und Pausen-Timer.",
              screen: <TrainingScreen />,
            },
            {
              caption: "Fortschritt",
              label:
                "Bildschirm «Fortschritt» mit Gewichtsverlauf, Kalorienbilanz und Tracking-Streak.",
              screen: <ProgressScreen />,
            },
          ].map((item) => (
            <figure key={item.caption} className="snap-center">
              <PhoneFrame label={item.label}>{item.screen}</PhoneFrame>
              <figcaption className="mt-4 text-center text-sm font-medium text-muted-foreground">
                {item.caption}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 border-t border-border/60 py-20 md:py-28">
        <div className="mx-auto max-w-3xl px-5">
          <SectionHeading eyebrow="Häufige Fragen" title="Gut zu wissen" />
          <div className="mt-12 divide-y divide-border rounded-3xl border border-border bg-card">
            {FAQ.map((item) => (
              <details key={item.question} className="group px-6">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left text-lg font-medium [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <span
                    aria-hidden="true"
                    className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-lg leading-none transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="pb-6 leading-relaxed text-muted-foreground">{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Download */}
      <section id="download" className="scroll-mt-20 border-t border-border/60 py-20 md:py-28">
        <div className="mx-auto max-w-3xl px-5 text-center">
          <SectionHeading eyebrow="Download" title={`${APP_NAME} für dein iPhone`} />
          <div className="mt-8">
            <Suspense fallback={<DownloadPanelFallback />}>
              <DownloadPanel />
            </Suspense>
          </div>
        </div>
      </section>
    </>
  );
}
