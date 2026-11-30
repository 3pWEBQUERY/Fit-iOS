import Link from "next/link";
import { EmptyState } from "@/components/admin/empty-state";
import { Button } from "@/components/ui/button";

export default function AdminNotFound() {
  return (
    <EmptyState
      title="Nicht gefunden"
      text="Diesen Bereich oder Datensatz gibt es nicht (mehr)."
      action={
        <Button asChild variant="outline">
          <Link href="/admin">Zum Dashboard</Link>
        </Button>
      }
    />
  );
}
