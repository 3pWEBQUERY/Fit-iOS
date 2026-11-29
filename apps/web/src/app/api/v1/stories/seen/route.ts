import { authenticate, handle, readJson } from "@/lib/api/http";
import { markStoriesSeen, storiesSeenSchema } from "@/lib/stories";

/** Merkt Story-Einträge als gesehen. Unbekannte IDs werden übergangen. */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const body = await readJson(request, storiesSeenSchema);
  await markStoriesSeen(auth.user.id, body.postIds);
  return new Response(null, { status: 204 });
});
