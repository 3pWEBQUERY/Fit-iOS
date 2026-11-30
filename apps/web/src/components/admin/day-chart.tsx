import { displayDay, parseDay } from "@/lib/dates";
import { formatInteger } from "@/lib/labels";

export type DayPoint = { day: string; value: number };

const weekdayFormatter = new Intl.DateTimeFormat("de-CH", { weekday: "short", timeZone: "UTC" });
const shortDayFormatter = new Intl.DateTimeFormat("de-CH", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "UTC",
});

/**
 * Säulendiagramm einer einzelnen Tagesreihe. Eine Serie, eine Farbe, eine
 * Achse; Werte per Hover/Fokus und zusätzlich als Tabelle.
 */
export function DayChart({
  title,
  unit,
  points,
}: {
  title: string;
  unit: string;
  points: DayPoint[];
}) {
  const max = Math.max(1, ...points.map((point) => point.value));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const peakIndex = points.findIndex((point) => point.value === max);
  const lastIndex = points.length - 1;

  return (
    <figure className="rounded-2xl border border-border bg-card p-5">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-muted-foreground">
          {formatInteger(total)} {unit} in {points.length} Tagen
        </span>
      </figcaption>

      {total === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          In diesem Zeitraum gibt es noch keine Daten.
        </p>
      ) : (
        <div className="mt-6" role="group" aria-label={`${title}: Säulendiagramm, Werte auch in der Tabelle darunter`}>
          <div className="flex h-44 items-end gap-0.5 border-b border-border">
            {points.map((point, index) => {
              const date = parseDay(point.day);
              const height = point.value === 0 ? 0 : Math.max(2, (point.value / max) * 100);
              const showValue = point.value > 0 && (index === peakIndex || index === lastIndex);
              return (
                <div
                  key={point.day}
                  tabIndex={0}
                  aria-label={`${displayDay(date)}: ${formatInteger(point.value)} ${unit}`}
                  className="group relative flex h-full flex-1 flex-col items-center justify-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showValue ? (
                    <span className="mb-1 text-xs tabular-nums text-foreground">
                      {formatInteger(point.value)}
                    </span>
                  ) : null}
                  <span
                    className="w-full max-w-6 rounded-t-[4px] bg-[var(--chart-series)] opacity-90 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    style={{ height: `${height}%` }}
                  />
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md group-hover:block group-focus-visible:block"
                  >
                    <span className="block text-muted-foreground">
                      {weekdayFormatter.format(date)} {displayDay(date)}
                    </span>
                    <span className="block font-medium tabular-nums">
                      {formatInteger(point.value)} {unit}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex gap-0.5" aria-hidden="true">
            {points.map((point, index) => (
              <span key={point.day} className="flex-1 text-center text-[11px] tabular-nums text-muted-foreground">
                {index % 2 === lastIndex % 2 ? shortDayFormatter.format(parseDay(point.day)) : ""}
              </span>
            ))}
          </div>
        </div>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Als Tabelle anzeigen
        </summary>
        <table className="mt-2 w-full max-w-xs text-left">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="py-1 font-normal">Tag</th>
              <th scope="col" className="py-1 text-right font-normal">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.day} className="border-t border-border">
                <td className="py-1 tabular-nums">{displayDay(parseDay(point.day))}</td>
                <td className="py-1 text-right tabular-nums">{formatInteger(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
