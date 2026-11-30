"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { adminSearchFoods, type FoodOption } from "@/lib/admin/upload-actions";

const SOURCE_LABELS: Record<string, string> = {
  OFF: "Open Food Facts",
  CUSTOM: "Eigenes",
  ADMIN: "Admin",
};

/** Auswahl eines Lebensmittels über die serverseitige Suche. */
export function FoodPicker({
  name,
  label,
  initialId,
  initialLabel,
  ownerUserId,
  required,
  invalid,
  onChange,
}: {
  name: string;
  label: string;
  initialId: string | null;
  initialLabel: string | null;
  /** Durchsucht zusätzlich die eigenen Lebensmittel dieser Person. */
  ownerUserId: string | null;
  required?: boolean;
  invalid?: boolean;
  onChange?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<{ id: string; label: string } | null>(
    initialId ? { id: initialId, label: initialLabel ?? "Unbekanntes Lebensmittel" } : null,
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FoodOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const requestId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Suche mit kurzer Verzögerung; veraltete Antworten werden verworfen.
  function search(value: string) {
    setQuery(value);
    if (timer.current) clearTimeout(timer.current);
    const current = ++requestId.current;
    const term = value.trim();
    if (term.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    timer.current = setTimeout(() => {
      adminSearchFoods(term, ownerUserId)
        .then((foods) => {
          if (current === requestId.current) setResults(foods);
        })
        .catch(() => {
          if (current === requestId.current) setFailed(true);
        })
        .finally(() => {
          if (current === requestId.current) setLoading(false);
        });
    }, 250);
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium" id={`${name}-label`}>
        {label}
      </p>
      <input type="hidden" name={name} value={selected?.id ?? ""} />
      <div
        className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${invalid ? "border-destructive" : "border-input"}`}
      >
        <span className="min-w-0 flex-1 truncate text-sm" data-testid={`food-current-${name}`}>
          {selected ? selected.label : "Kein Lebensmittel verknüpft"}
        </span>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" size="sm">
              {selected ? "Ändern" : "Auswählen"}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Lebensmittel auswählen</DialogTitle>
              <DialogDescription>
                Suche nach Name oder Marke. Die Nährwerte des Eintrags werden beim Speichern aus dem
                gewählten Lebensmittel neu berechnet.
              </DialogDescription>
            </DialogHeader>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                autoFocus
                type="search"
                value={query}
                onChange={(event) => search(event.target.value)}
                placeholder="z. B. Haferflocken"
                aria-label="Lebensmittel suchen"
                className="h-9 pl-8"
              />
            </div>
            <div className="max-h-72 min-h-24 overflow-y-auto" aria-live="polite" aria-busy={loading}>
              {loading ? (
                <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Suche läuft
                </p>
              ) : failed ? (
                <p className="p-3 text-sm text-destructive">
                  Die Suche ist fehlgeschlagen. Bitte versuche es erneut.
                </p>
              ) : query.trim().length < 2 ? (
                <p className="p-3 text-sm text-muted-foreground">Gib mindestens zwei Zeichen ein.</p>
              ) : results.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">Keine Lebensmittel gefunden.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {results.map((food) => (
                    <li key={food.id}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-muted"
                        onClick={() => {
                          setSelected({
                            id: food.id,
                            label: food.brand ? `${food.name} (${food.brand})` : food.name,
                          });
                          setOpen(false);
                          onChange?.();
                        }}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{food.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[food.brand, food.kcal !== null ? `${Math.round(food.kcal)} kcal/100 g` : null]
                              .filter(Boolean)
                              .join(" · ") || "Keine Angaben"}
                          </span>
                        </span>
                        <Badge variant="secondary">{SOURCE_LABELS[food.source] ?? food.source}</Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </DialogContent>
        </Dialog>
        {selected && !required ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelected(null);
              onChange?.();
            }}
          >
            Verknüpfung lösen
          </Button>
        ) : null}
      </div>
    </div>
  );
}
