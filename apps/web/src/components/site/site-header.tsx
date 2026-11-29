import Link from "next/link";
import { Logo } from "@/components/site/logo";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { Button } from "@/components/ui/button";
import { APP_NAME } from "@/lib/brand";

const NAVIGATION = [
  { href: "/#funktionen", label: "Funktionen" },
  { href: "/#einblicke", label: "Einblicke" },
  { href: "/#faq", label: "Fragen" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link href="/" aria-label={`${APP_NAME} – zur Startseite`} className="rounded-lg">
          <Logo />
        </Link>
        <nav aria-label="Hauptnavigation" className="hidden items-center gap-1 md:flex">
          {NAVIGATION.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          <Button asChild size="lg" className="rounded-full px-4">
            <Link href="/#download">App holen</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
