"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 px-6 py-14 text-center"
    >
      <TriangleAlert className="size-8 text-destructive" aria-hidden="true" />
      <h1 className="text-lg font-semibold">Diese Ansicht konnte nicht geladen werden</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Es ist ein Fehler aufgetreten. Deine Daten sind unverändert. Versuche es erneut; wenn der
        Fehler bleibt, prüfe die Verbindung zur Datenbank.
        {error.digest ? ` Fehlercode: ${error.digest}` : ""}
      </p>
      <Button onClick={reset} variant="outline">
        Erneut versuchen
      </Button>
    </div>
  );
}
