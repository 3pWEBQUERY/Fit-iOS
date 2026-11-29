export const PAGE_SIZE = 25;

export type RawSearchParams = Record<string, string | string[] | undefined>;

export type ListParams = {
  q: string;
  page: number;
  sort: string | null;
  dir: "asc" | "desc";
  /** Filterwerte ohne das Präfix `f_`. */
  filters: Record<string, string>;
};

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/** Liest Suche, Sortierung, Seite und Filter aus der URL. */
export function parseListParams(raw: RawSearchParams): ListParams {
  const page = Number.parseInt(first(raw.page), 10);
  const filters: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith("f_")) {
      const text = first(value);
      if (text) filters[key.slice(2)] = text.slice(0, 200);
    }
  }
  return {
    q: first(raw.q).slice(0, 100),
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 100_000) : 1,
    sort: first(raw.sort) || null,
    dir: first(raw.dir) === "asc" ? "asc" : "desc",
    filters,
  };
}

/** Baut die Query für einen Link, der einzelne Parameter ändert. */
export function listQuery(
  params: ListParams,
  overrides: Partial<{ q: string; page: number; sort: string; dir: "asc" | "desc" }>,
): string {
  const next = { ...params, ...overrides };
  const search = new URLSearchParams();
  if (next.q) search.set("q", next.q);
  if (next.sort) {
    search.set("sort", next.sort);
    search.set("dir", next.dir);
  }
  if (next.page > 1) search.set("page", String(next.page));
  for (const [key, value] of Object.entries(params.filters)) search.set(`f_${key}`, value);
  const text = search.toString();
  return text ? `?${text}` : "";
}
