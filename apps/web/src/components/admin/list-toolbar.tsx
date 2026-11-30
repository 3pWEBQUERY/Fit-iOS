import Link from "next/link";
import { Search } from "lucide-react";
import { NativeSelect } from "@/components/admin/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ListParams } from "@/lib/admin/list-params";
import type { ResourceDef } from "@/lib/admin/resources/types";

/**
 * Such- und Filterleiste als GET-Formular: Der Zustand steht in der URL und
 * die Liste funktioniert auch ohne JavaScript.
 */
export function ListToolbar({ resource, params }: { resource: ResourceDef; params: ListParams }) {
  const { search, filters } = resource.list;
  const hasActive =
    params.q.length > 0 || Object.keys(params.filters).length > 0 || params.sort !== null;

  return (
    <form
      method="get"
      action={`/admin/${resource.slug}`}
      role="search"
      aria-label={`${resource.plural} durchsuchen und filtern`}
      className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-3"
    >
      {search ? (
        <div className="min-w-56 flex-1 space-y-1.5">
          <Label htmlFor="list-q">Suche</Label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="list-q"
              name="q"
              type="search"
              defaultValue={params.q}
              placeholder={search.placeholder}
              className="h-9 pl-8"
            />
          </div>
        </div>
      ) : null}

      {filters.map((filter) => {
        const id = `list-f-${filter.name}`;
        const value = params.filters[filter.name] ?? "";
        return (
          <div key={filter.name} className="w-full space-y-1.5 sm:w-44">
            <Label htmlFor={id}>{filter.label}</Label>
            {filter.type === "select" ? (
              <NativeSelect id={id} name={`f_${filter.name}`} defaultValue={value}>
                <option value="">Alle</option>
                {filter.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input
                id={id}
                name={`f_${filter.name}`}
                type={filter.type === "date" ? "date" : "text"}
                defaultValue={value}
                placeholder={filter.placeholder}
                className="h-9"
              />
            )}
          </div>
        );
      })}

      {resource.softDelete ? (
        <div className="w-full space-y-1.5 sm:w-40">
          <Label htmlFor="list-f-deleted">Status</Label>
          <NativeSelect
            id="list-f-deleted"
            name="f_deleted"
            defaultValue={params.filters.deleted ?? ""}
          >
            <option value="">Aktiv</option>
            <option value="deleted">Gelöscht</option>
            <option value="all">Alle</option>
          </NativeSelect>
        </div>
      ) : null}

      {params.sort ? (
        <>
          <input type="hidden" name="sort" value={params.sort} />
          <input type="hidden" name="dir" value={params.dir} />
        </>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" size="lg">
          Anwenden
        </Button>
        {hasActive ? (
          <Button asChild variant="ghost" size="lg">
            <Link href={`/admin/${resource.slug}`}>Zurücksetzen</Link>
          </Button>
        ) : null}
      </div>
    </form>
  );
}
