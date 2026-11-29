import { z } from "zod";
import { authenticate, handle, json, readJson } from "@/lib/api/http";
import { withMediaErrors } from "@/lib/api/media-errors";
import { confirmUpload } from "@/lib/media";

const bodySchema = z.object({ mediaId: z.uuid() });

/** Schritt 2: bestätigt den Upload; danach ist das Bild verwendbar. */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "upload", limitPerMinute: 30 });
  const body = await readJson(request, bodySchema);
  const media = await withMediaErrors(() =>
    confirmUpload({ mediaId: body.mediaId, owner: { userId: auth.user.id } }),
  );
  return json({
    media: {
      id: media.id,
      contentType: media.contentType,
      sizeBytes: media.sizeBytes,
      url: `/api/media/${media.id}`,
    },
  });
});
