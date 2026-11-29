import { z } from "zod";
import { authenticate, handle, json, readJson } from "@/lib/api/http";
import { withMediaErrors } from "@/lib/api/media-errors";
import { createUpload } from "@/lib/media";

const bodySchema = z.object({
  contentType: z.string().max(100),
  sizeBytes: z.number().int().positive(),
  /** Wofür das Bild gedacht ist; bestimmt, wer es sehen darf. */
  purpose: z.enum(["foodEntry", "food", "recipe", "post", "avatar"]),
  /** Optional vom Client vergebene ID (für Wiederholungen nach Abbruch). */
  mediaId: z.uuid().optional(),
});

/** Schritt 1: presigned PUT-URL für den direkten Upload in den privaten Bucket. */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "upload", limitPerMinute: 30 });
  const body = await readJson(request, bodySchema);
  const ticket = await withMediaErrors(() =>
    createUpload({
      owner: { userId: auth.user.id },
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
      // Beitragsbilder und Profilbilder sehen alle angemeldeten Mitglieder.
      access: body.purpose === "post" || body.purpose === "avatar" ? "AUTHENTICATED" : "PRIVATE",
      mediaId: body.mediaId,
    }),
  );
  return json(ticket, { status: 201 });
});
