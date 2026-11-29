import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="text-sm font-medium text-brand-text">Fehler 404</p>
      <h1 className="text-3xl font-semibold tracking-tight">Diese Seite gibt es nicht</h1>
      <p className="max-w-md text-muted-foreground">
        Der Link ist veraltet oder enthält einen Tippfehler.
      </p>
      <Button asChild className="mt-2 h-11 rounded-full px-5">
        <Link href="/">Zur Startseite</Link>
      </Button>
    </main>
  );
}
