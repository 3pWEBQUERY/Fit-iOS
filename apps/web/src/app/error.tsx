"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function GlobalError({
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
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Da ist etwas schiefgelaufen</h1>
      <p className="max-w-md text-muted-foreground">
        Die Seite konnte nicht geladen werden. Bitte versuche es noch einmal.
        {error.digest ? ` Fehlercode: ${error.digest}` : ""}
      </p>
      <Button onClick={reset} className="mt-2 h-11 rounded-full px-5">
        Erneut versuchen
      </Button>
    </main>
  );
}
