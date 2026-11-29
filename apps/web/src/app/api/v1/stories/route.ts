import { authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { resolveToday } from "@/lib/duels";
import { getStories, storiesQuerySchema } from "@/lib/stories";

/**
 * Storys: sichtbare Beiträge der letzten 24 Stunden, gruppiert nach Konto bzw.
 * Wettkampf. Ohne `scope` gilt die Einstellung im Profil.
 */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const query = parseQuery(request, storiesQuerySchema);
  const stories = await getStories(auth.user, {
    scope: query.scope,
    today: resolveToday(query.today),
  });
  return json(stories);
});
