import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { displayDateTime, displayDay } from "@/lib/dates";
import { shortId } from "@/lib/labels";
import type { FilterDef, Row } from "@/lib/admin/resources/types";
import { isUuid } from "@/lib/uuid";

export type UserRef = { id: string; displayName: string | null } | null | undefined;

/** Typisierter Zugriff auf eine generische Tabellenzeile. */
export function typed<T>(row: Row): T {
  return row as unknown as T;
}

export function UserCell({ user }: { user: UserRef }) {
  if (!user) return <span className="text-muted-foreground">–</span>;
  return (
    <Link href={`/admin/users/${user.id}`} className="group block min-w-28">
      <span className="block font-medium group-hover:underline">
        {user.displayName ?? "Ohne Anzeigename"}
      </span>
      <span className="block font-mono text-xs text-muted-foreground">{shortId(user.id)}</span>
    </Link>
  );
}

export function DayCell({ value }: { value: Date | null | undefined }) {
  return <span className="whitespace-nowrap tabular-nums">{value ? displayDay(value) : "–"}</span>;
}

export function DateTimeCell({ value }: { value: Date | null | undefined }) {
  return (
    <span className="whitespace-nowrap tabular-nums text-muted-foreground">
      {value ? displayDateTime(value) : "–"}
    </span>
  );
}

export function Thumb({ mediaId, alt }: { mediaId: string | null | undefined; alt: string }) {
  if (!mediaId) return <span className="text-muted-foreground">–</span>;
  return (
    // Die Route leitet auf eine kurzlebige signierte URL um; next/image passt hier nicht.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/media/${mediaId}`}
      alt={alt}
      loading="lazy"
      className="size-10 rounded-lg border border-border bg-muted object-cover"
    />
  );
}

export function YesNo({ value, yes, no }: { value: boolean; yes: string; no: string }) {
  return <Badge variant={value ? "default" : "secondary"}>{value ? yes : no}</Badge>;
}

export function Clip({ text, max = 80 }: { text: string | null | undefined; max?: number }) {
  if (!text) return <span className="text-muted-foreground">–</span>;
  return (
    <span className="block max-w-xs whitespace-normal break-words" title={text.length > max ? text : undefined}>
      {text.length > max ? `${text.slice(0, max)}…` : text}
    </span>
  );
}

const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });

/** Bedingung «Nutzer»: vollständige ID oder Teil des Anzeigenamens. */
export function userCondition(value: string, relation = "user", idColumn = "userId") {
  return isUuid(value)
    ? { [idColumn]: value }
    : { [relation]: { displayName: contains(value) } };
}

export const userFilter: FilterDef = {
  name: "user",
  label: "Nutzer",
  type: "text",
  placeholder: "ID oder Anzeigename",
  where: (value) => userCondition(value),
};

function dayOrUndefined(value: string): Date | undefined {
  const date = new Date(`${value}T00:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(date.getTime()) ? date : undefined;
}

/** Filter «Von» und «Bis» auf eine Datumsspalte. */
export function dayRangeFilters(column = "date"): FilterDef[] {
  return [
    {
      name: "from",
      label: "Von",
      type: "date",
      where: (value) => {
        const date = dayOrUndefined(value);
        return date ? { [column]: { gte: date } } : undefined;
      },
    },
    {
      name: "to",
      label: "Bis",
      type: "date",
      where: (value) => {
        const date = dayOrUndefined(value);
        if (!date) return undefined;
        // Bei Zeitstempel-Spalten den ganzen Tag einschliessen.
        const end = new Date(date.getTime() + 24 * 60 * 60 * 1000 - 1);
        return { [column]: { lte: end } };
      },
    },
  ];
}

export const imageFilter: FilterDef = {
  name: "image",
  label: "Bild",
  type: "select",
  options: [
    { value: "with", label: "Mit Bild" },
    { value: "without", label: "Ohne Bild" },
  ],
  where: (value) =>
    value === "with" ? { imageId: { not: null } } : value === "without" ? { imageId: null } : undefined,
};

export { contains };
