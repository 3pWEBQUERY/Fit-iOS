import { authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { searchUsers, userSearchQuerySchema } from "@/lib/social";

/** Sucht Konten über den Anzeigenamen. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const query = parseQuery(request, userSearchQuerySchema);
  return json({ users: await searchUsers(auth.user.id, query.q, query.limit) });
});
