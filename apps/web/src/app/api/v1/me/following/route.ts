import { authenticate, handle, json } from "@/lib/api/http";
import { listFollowing } from "@/lib/social";

/** Konten, denen ich folge. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  return json({ users: await listFollowing(auth.user.id) });
});
