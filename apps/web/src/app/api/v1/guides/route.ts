import { z } from "zod";
import { authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { db } from "@/lib/db";
import { serializeGuide } from "@/lib/sync/serialize";

const querySchema = z.object({
  category: z.enum(["WEIGHT_LOSS", "MUSCLE_GAIN", "RECOVERY", "NUTRITION"]).optional(),
});

/** Veröffentlichte Guides, optional nach Kategorie gefiltert. */
export const GET = handle(async (request: Request) => {
  await authenticate(request);
  const query = parseQuery(request, querySchema);
  const guides = await db.guide.findMany({
    where: { deletedAt: null, isPublished: true, category: query.category },
    orderBy: [{ category: "asc" }, { position: "asc" }, { title: "asc" }],
  });
  return json({ guides: guides.map(serializeGuide) });
});
