import { authenticate, handle, json } from "@/lib/api/http";
import { DEFAULT_DISPLAY_NAME } from "@/lib/community";
import { db } from "@/lib/db";

/** Von mir blockierte Konten. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const blocks = await db.block.findMany({
    where: { blockerId: auth.user.id },
    include: { blocked: { select: { id: true, displayName: true } } },
    orderBy: { createdAt: "desc" },
  });
  return json({
    blocks: blocks.map((block) => ({
      userId: block.blockedId,
      displayName: block.blocked.displayName ?? DEFAULT_DISPLAY_NAME,
      createdAt: block.createdAt.toISOString(),
    })),
  });
});
