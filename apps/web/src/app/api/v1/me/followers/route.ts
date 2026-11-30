import { authenticate, handle, json } from "@/lib/api/http";
import { listFollowers } from "@/lib/social";

/** Konten, die mir folgen. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  return json({ users: await listFollowers(auth.user.id) });
});
