import { ApiError, authenticate, bearerToken, handle, json } from "@/lib/api/http";
import { adminFromRequest } from "@/lib/auth/admin";
import { db } from "@/lib/db";
import { isStorageConfigured } from "@/lib/env";
import { canViewMedia, type MediaViewer } from "@/lib/media";
import { DOWNLOAD_URL_TTL_SECONDS, presignDownload } from "@/lib/storage";
import { isUuid } from "@/lib/uuid";

/**
 * Liefert ein Bild aus dem privaten Bucket: Berechtigung prüfen, dann per 302
 * auf eine kurzlebige presigned GET-URL weiterleiten. Mit `?format=json`
 * kommt die URL als JSON zurück (für die App, die den Redirect selbst lädt).
 */
export const GET = handle<RouteContext<"/api/media/[id]">>(async (request, context) => {
  const { id } = await context.params;
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Bild nicht gefunden.");

  let viewer: MediaViewer;
  if (bearerToken(request)) {
    const auth = await authenticate(request, { scope: "media", limitPerMinute: 600 });
    viewer = { kind: "user", userId: auth.user.id };
  } else if (await adminFromRequest(request)) {
    viewer = { kind: "admin" };
  } else {
    throw new ApiError(401, "unauthorized", "Anmeldung erforderlich.");
  }

  const media = await db.media.findUnique({ where: { id } });
  if (!media || !canViewMedia(media, viewer)) {
    throw new ApiError(404, "not_found", "Bild nicht gefunden.");
  }
  if (!isStorageConfigured()) {
    throw new ApiError(503, "storage_unavailable", "Der Bildspeicher ist nicht erreichbar.");
  }

  const url = await presignDownload(media.key, media.contentType);
  if (new URL(request.url).searchParams.get("format") === "json") {
    return json({ url, expiresIn: DOWNLOAD_URL_TTL_SECONDS, contentType: media.contentType });
  }
  return new Response(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": "private, no-store" },
  });
});
