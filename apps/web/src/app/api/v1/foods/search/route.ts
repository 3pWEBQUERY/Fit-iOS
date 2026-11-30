import { z } from "zod";
import { authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { searchFoods } from "@/lib/foods";
import { serializeFood } from "@/lib/sync/serialize";

const querySchema = z.object({
  q: z.string().trim().max(100).default(""),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

/** Live-Suche der App: eigene und globale Lebensmittel in der eigenen Datenbank. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "food-search", limitPerMinute: 240 });
  const query = parseQuery(request, querySchema);
  const foods = await searchFoods(auth.user.id, query.q, query.limit);
  return json({ foods: foods.map(serializeFood) });
});
