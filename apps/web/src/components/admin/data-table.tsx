import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, Pencil } from "lucide-react";
import { ActionButton } from "@/components/admin/confirm-button";
import { EmptyState } from "@/components/admin/empty-state";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listQuery, PAGE_SIZE, type ListParams } from "@/lib/admin/list-params";
import { deleteResource, restoreResource, runRowAction } from "@/lib/admin/resource-actions";
import type { ListResult } from "@/lib/admin/resources/engine";
import type { ResourceDef } from "@/lib/admin/resources/types";
import { cn } from "@/lib/utils";

export function DataTable({
  resource,
  params,
  result,
}: {
  resource: ResourceDef;
  params: ListParams;
  result: ListResult;
}) {
  const base = `/admin/${resource.slug}`;
  const filtered = params.q.length > 0 || Object.keys(params.filters).length > 0;

  if (result.rows.length === 0) {
    return filtered ? (
      <EmptyState
        title="Keine Treffer"
        text="Zu dieser Suche oder diesen Filtern gibt es keine Einträge."
        action={
          <Button asChild variant="outline">
            <Link href={base}>Filter zurücksetzen</Link>
          </Button>
        }
      />
    ) : (
      <EmptyState title={`Noch keine ${resource.plural}`} text={resource.list.emptyText} />
    );
  }

  const from = (result.page - 1) * PAGE_SIZE + 1;
  const to = from + result.rows.length - 1;
  const openable = Boolean(resource.form || resource.detail || resource.hasCustomPage);
  const hasActions = openable || resource.canDelete || Boolean(resource.rowActions?.length);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {resource.list.columns.map((column) => {
              const active = column.sortKey !== undefined && result.sort.key === column.sortKey;
              const nextDir = active && result.sort.dir === "asc" ? "desc" : "asc";
              return (
                <TableHead
                  key={column.key}
                  className={cn(column.align === "right" && "text-right")}
                  aria-sort={
                    active ? (result.sort.dir === "asc" ? "ascending" : "descending") : undefined
                  }
                >
                  {column.sortKey ? (
                    <Link
                      href={`${base}${listQuery(params, { sort: column.sortKey, dir: nextDir, page: 1 })}`}
                      className={cn(
                        "inline-flex items-center gap-1 hover:text-foreground",
                        active && "text-foreground",
                      )}
                    >
                      {column.label}
                      {active ? (
                        result.sort.dir === "asc" ? (
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3.5 opacity-40" aria-hidden="true" />
                      )}
                    </Link>
                  ) : (
                    column.label
                  )}
                </TableHead>
              );
            })}
            {hasActions ? <TableHead className="text-right">Aktionen</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {result.rows.map((row) => {
            const isDeleted = resource.softDelete && row.deletedAt !== null && row.deletedAt !== undefined;
            const title = resource.title(row);
            return (
              <TableRow key={row.id} className={cn(isDeleted && "opacity-60")}>
                {resource.list.columns.map((column) => (
                  <TableCell
                    key={column.key}
                    className={cn("align-top", column.align === "right" && "text-right tabular-nums")}
                  >
                    {column.render(row)}
                  </TableCell>
                ))}
                {hasActions ? (
                  <TableCell className="align-top">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {openable && !isDeleted ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={`${base}/${row.id}`} aria-label={`${title} öffnen`}>
                            <Pencil aria-hidden="true" />
                            {resource.canEdit ? "Bearbeiten" : "Ansehen"}
                          </Link>
                        </Button>
                      ) : null}
                      {resource.rowActions
                        ?.filter((action) => !isDeleted && (action.visible?.(row) ?? true))
                        .map((action) => (
                          <ActionButton
                            key={action.key}
                            action={runRowAction.bind(null, resource.slug, action.key, row.id)}
                            confirm={action.confirm}
                            variant={action.variant === "destructive" ? "destructive" : "outline"}
                          >
                            {action.label}
                          </ActionButton>
                        ))}
                      {resource.canDelete && !isDeleted ? (
                        <ActionButton
                          action={deleteResource.bind(null, resource.slug, row.id)}
                          variant="destructive"
                          confirm={{
                            title: `${resource.singular} löschen?`,
                            description: resource.softDelete
                              ? `«${title}» wird als gelöscht markiert und verschwindet beim nächsten Sync aus der App. Du kannst den Eintrag hier wiederherstellen.`
                              : `«${title}» wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.`,
                            confirmLabel: "Löschen",
                          }}
                        >
                          Löschen
                        </ActionButton>
                      ) : null}
                      {resource.canDelete && isDeleted ? (
                        <ActionButton action={restoreResource.bind(null, resource.slug, row.id)}>
                          Wiederherstellen
                        </ActionButton>
                      ) : null}
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
        <p className="text-muted-foreground" aria-live="polite">
          {from}–{to} von {result.total}
        </p>
        <nav aria-label="Seiten" className="flex items-center gap-2">
          {result.page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`${base}${listQuery(params, { page: result.page - 1 })}`}>Zurück</Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              Zurück
            </Button>
          )}
          <span className="tabular-nums text-muted-foreground">
            Seite {result.page} von {result.pageCount}
          </span>
          {result.page < result.pageCount ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`${base}${listQuery(params, { page: result.page + 1 })}`}>Weiter</Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled>
              Weiter
            </Button>
          )}
        </nav>
      </div>
    </div>
  );
}
