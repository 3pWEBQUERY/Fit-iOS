import { exportFileName, exportUserData } from "@/lib/account";
import { writeAudit } from "@/lib/admin/audit";
import { ApiError, handle, json } from "@/lib/api/http";
import { adminFromRequest } from "@/lib/auth/admin";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

/** Datenexport eines Kontos für Auskunftsbegehren. Der Zugriff wird protokolliert. */
export const GET = handle<RouteContext<"/admin/users/[id]/export">>(async (request, context) => {
  const admin = await adminFromRequest(request);
  if (!admin) throw new ApiError(401, "unauthorized", "Anmeldung erforderlich.");
  const { id } = await context.params;
  const data = isUuid(id) ? await exportUserData(id) : null;
  if (!data) throw new ApiError(404, "not_found", "Konto nicht gefunden.");

  await writeAudit(db, {
    adminUserId: admin.admin.id,
    action: "user.export",
    entityType: "user",
    entityId: id,
    targetUserId: id,
    summary: "Vollständiger Datenexport des Kontos heruntergeladen",
  });

  return json(data, {
    headers: { "Content-Disposition": `attachment; filename="${exportFileName(id)}"` },
  });
});
