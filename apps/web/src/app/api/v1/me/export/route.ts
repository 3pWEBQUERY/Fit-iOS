import { exportFileName, exportUserData } from "@/lib/account";
import { ApiError, authenticate, handle, json } from "@/lib/api/http";

/** Alle eigenen Daten als JSON (Auskunft und Datenübertragbarkeit). */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, {
    allowBlocked: true,
    scope: "export",
    limitPerMinute: 5,
  });
  const data = await exportUserData(auth.user.id);
  if (!data) throw new ApiError(404, "not_found", "Konto nicht gefunden.");
  return json(data, {
    headers: {
      "Content-Disposition": `attachment; filename="${exportFileName(auth.user.id)}"`,
    },
  });
});
