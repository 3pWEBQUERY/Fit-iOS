import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { ResourceForm } from "@/components/admin/resource-form";
import { getResource } from "@/lib/admin/resources";
import { requireAdmin } from "@/lib/auth/admin";

export async function generateMetadata(props: PageProps<"/admin/[resource]/new">): Promise<Metadata> {
  const { resource: slug } = await props.params;
  const resource = getResource(slug);
  return { title: resource ? `${resource.singular} anlegen` : "Nicht gefunden" };
}

export default async function ResourceCreatePage(props: PageProps<"/admin/[resource]/new">) {
  const { resource: slug } = await props.params;
  const resource = getResource(slug);
  if (!resource?.form || !resource.canCreate) notFound();
  await requireAdmin();

  return (
    <>
      <PageHeader
        title={`${resource.singular} anlegen`}
        back={{ href: `/admin/${resource.slug}`, label: resource.plural }}
      />
      <div className="max-w-3xl rounded-2xl border border-border bg-card p-5">
        <ResourceForm
          slug={resource.slug}
          id={null}
          fields={resource.form.fields}
          initialValues={resource.form.createValues?.() ?? {}}
          relationLabels={{}}
          ownerUserId={null}
          submitLabel="Anlegen"
        />
      </div>
    </>
  );
}
