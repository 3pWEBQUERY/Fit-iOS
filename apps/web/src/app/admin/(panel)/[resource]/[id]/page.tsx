import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/confirm-button";
import { PageHeader } from "@/components/admin/page-header";
import { ResourceForm } from "@/components/admin/resource-form";
import { Badge } from "@/components/ui/badge";
import { auditView } from "@/lib/admin/audit";
import { deleteResource, restoreResource } from "@/lib/admin/resource-actions";
import { getResource } from "@/lib/admin/resources";
import { findResourceRow } from "@/lib/admin/resources/engine";
import { requireAdmin } from "@/lib/auth/admin";
import { displayDateTime } from "@/lib/dates";
import { isUuid } from "@/lib/uuid";

export async function generateMetadata(props: PageProps<"/admin/[resource]/[id]">): Promise<Metadata> {
  const { resource: slug } = await props.params;
  return { title: getResource(slug)?.singular ?? "Nicht gefunden" };
}

export default async function ResourceDetailPage(props: PageProps<"/admin/[resource]/[id]">) {
  const { resource: slug, id } = await props.params;
  const resource = getResource(slug);
  if (!resource || !isUuid(id) || (!resource.form && !resource.detail)) notFound();
  const { admin } = await requireAdmin();

  const row = await findResourceRow(resource, id, {
    ...resource.form?.include,
    ...resource.detailInclude,
  });
  if (!row) notFound();

  const ownerId = typeof row.userId === "string" ? row.userId : null;
  if (resource.auditViews) {
    await auditView({
      adminUserId: admin.id,
      action: `${resource.model}.view`,
      entityType: resource.model,
      entityId: id,
      targetUserId: ownerId,
      summary: `${resource.singular} «${resource.title(row)}» angesehen`,
    });
  }

  const isDeleted = resource.softDelete && row.deletedAt instanceof Date;
  const title = resource.title(row);
  const listHref = `/admin/${resource.slug}`;

  return (
    <>
      <PageHeader
        title={title}
        description={`${resource.singular} · zuletzt geändert ${row.updatedAt instanceof Date ? displayDateTime(row.updatedAt) : "unbekannt"}`}
        back={{ href: listHref, label: resource.plural }}
        actions={
          <>
            {ownerId ? (
              <Link href={`/admin/users/${ownerId}`} className="text-sm underline underline-offset-4">
                Zum Konto
              </Link>
            ) : null}
            {isDeleted ? <Badge variant="destructive">Gelöscht</Badge> : null}
            {resource.canDelete && isDeleted ? (
              <ActionButton action={restoreResource.bind(null, resource.slug, id)} size="lg">
                Wiederherstellen
              </ActionButton>
            ) : null}
            {resource.canDelete && !isDeleted ? (
              <ActionButton
                action={deleteResource.bind(null, resource.slug, id)}
                variant="destructive"
                size="lg"
                redirectTo={listHref}
                confirm={{
                  title: `${resource.singular} löschen?`,
                  description: resource.softDelete
                    ? `«${title}» wird als gelöscht markiert und verschwindet beim nächsten Sync aus der App. Du kannst den Eintrag in der Liste unter Status «Gelöscht» wiederherstellen.`
                    : `«${title}» wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.`,
                  confirmLabel: "Löschen",
                }}
              >
                Löschen
              </ActionButton>
            ) : null}
          </>
        }
      />

      <div className="max-w-4xl space-y-6">
        {resource.form && resource.canEdit && !isDeleted ? (
          <div className="rounded-2xl border border-border bg-card p-5">
            <ResourceForm
              slug={resource.slug}
              id={id}
              fields={resource.form.fields}
              initialValues={resource.form.toValues(row)}
              relationLabels={resource.form.relationLabels?.(row) ?? {}}
              ownerUserId={ownerId}
              submitLabel="Speichern"
            />
          </div>
        ) : null}
        {isDeleted ? (
          <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
            Dieser Datensatz ist gelöscht. Stelle ihn wieder her, um ihn zu bearbeiten.
          </p>
        ) : null}
        {resource.detail && !isDeleted ? resource.detail(row) : null}
      </div>
    </>
  );
}
