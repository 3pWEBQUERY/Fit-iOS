import { writeAudit } from "@/lib/admin/audit";
import { ApiError, handle } from "@/lib/api/http";
import { adminFromRequest } from "@/lib/auth/admin";
import { db } from "@/lib/db";
import { formatDay } from "@/lib/dates";

function csvCell(value: string): string {
  // Formeln in Tabellenkalkulationen entschärfen und Anführungszeichen maskieren.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Warteliste als CSV. Der Export wird protokolliert. */
export const GET = handle(async (request: Request) => {
  const admin = await adminFromRequest(request);
  if (!admin) throw new ApiError(401, "unauthorized", "Anmeldung erforderlich.");

  const rows = await db.waitlistSignup.findMany({ orderBy: { createdAt: "asc" } });
  const lines = [
    ["E-Mail-Adresse", "Eingetragen", "Einwilligung", "Herkunft"].map(csvCell).join(";"),
    ...rows.map((row) =>
      [row.email, row.createdAt.toISOString(), row.consentAt.toISOString(), row.source ?? ""]
        .map(csvCell)
        .join(";"),
    ),
  ];

  await writeAudit(db, {
    adminUserId: admin.admin.id,
    action: "waitlistSignup.export",
    entityType: "waitlistSignup",
    summary: `Warteliste exportiert (${rows.length} Adressen)`,
  });

  // BOM, damit Excel Umlaute korrekt liest.
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="fit-warteliste-${formatDay(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
