import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Plus } from "lucide-react";
import { DataTable } from "@/components/admin/data-table";
import { ListToolbar } from "@/components/admin/list-toolbar";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { parseListParams } from "@/lib/admin/list-params";
import { getResource } from "@/lib/admin/resources";
import { listResource } from "@/lib/admin/resources/engine";
import { requireAdmin } from "@/lib/auth/admin";

export async function generateMetadata(props: PageProps<"/admin/[resource]">): Promise<Metadata> {
  const { resource: slug } = await props.params;
  return { title: getResource(slug)?.plural ?? "Nicht gefunden" };
}

export default async function ResourceListPage(props: PageProps<"/admin/[resource]">) {
  const { resource: slug } = await props.params;
  const resource = getResource(slug);
  if (!resource) notFound();
  await requireAdmin();

  const params = parseListParams(await props.searchParams);
  const result = await listResource(resource, params);

  return (
    <>
      <PageHeader
        title={resource.plural}
        description={resource.description}
        actions={
          <>
            {resource.slug === "waitlist" ? (
              <Button asChild variant="outline" size="lg">
                {/* Datei-Download aus einem Route Handler, keine Seitennavigation. */}
                <a href="/admin/waitlist/export" download>
                  <Download aria-hidden="true" />
                  Als CSV exportieren
                </a>
              </Button>
            ) : null}
            {resource.canCreate ? (
              <Button asChild size="lg">
                <Link href={`/admin/${resource.slug}/new`}>
                  <Plus aria-hidden="true" />
                  {resource.singular} anlegen
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <ListToolbar resource={resource} params={params} />
      <DataTable resource={resource} params={params} result={result} />
    </>
  );
}
