import { deploymentEnvironment } from "@/lib/environment";
import { cn } from "@/lib/utils";

/**
 * Zeigt, ob der Admin die Produktion oder Staging bearbeitet. Beide haben
 * eigene Daten; Debug-Builds der App sprechen mit Staging.
 */
export function EnvironmentBadge({ className }: { className?: string }) {
  const environment = deploymentEnvironment();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
        environment.isProduction
          ? "border-border bg-muted text-muted-foreground"
          : "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200",
        className,
      )}
      title={
        environment.isProduction
          ? "Produktion: echte Daten. Release-Builds der App sprechen mit dieser Umgebung."
          : "Nicht die Produktion: eigene Datenbank. Debug-Builds der App sprechen mit Staging."
      }
    >
      <span className="sr-only">Umgebung: </span>
      {environment.label}
    </span>
  );
}
