import Link from "next/link";
import { Logo } from "@/components/site/logo";
import { APP_NAME } from "@/lib/brand";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-12 md:flex-row md:items-start md:justify-between">
        <div className="max-w-sm space-y-3">
          <Logo />
          <p className="text-sm leading-relaxed text-muted-foreground">
            {APP_NAME} ersetzt keine medizinische Beratung. Sprich bei gesundheitlichen Fragen mit
            einer Fachperson.
          </p>
        </div>
        <nav aria-label="Rechtliches" className="flex flex-col gap-2 text-sm">
          <Link href="/impressum" className="text-muted-foreground hover:text-foreground">
            Impressum
          </Link>
          <Link href="/datenschutz" className="text-muted-foreground hover:text-foreground">
            Datenschutzerklärung
          </Link>
          <Link href="/#faq" className="text-muted-foreground hover:text-foreground">
            Häufige Fragen
          </Link>
        </nav>
        <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
          Produktdaten stammen teilweise von{" "}
          <a
            href="https://world.openfoodfacts.org"
            rel="noopener noreferrer"
            target="_blank"
            className="text-foreground underline underline-offset-4"
          >
            Open Food Facts
          </a>{" "}
          und stehen unter der{" "}
          <a
            href="https://opendatacommons.org/licenses/odbl/1-0/"
            rel="noopener noreferrer"
            target="_blank"
            className="text-foreground underline underline-offset-4"
          >
            Open Database License (ODbL)
          </a>
          .
        </p>
      </div>
    </footer>
  );
}
