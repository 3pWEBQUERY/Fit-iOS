import { authenticate, enforceRateLimit, handle, json, parseQuery, readJson } from "@/lib/api/http";
import { createDuel, duelInputSchema, listDuels, resolveToday, todayQuerySchema } from "@/lib/duels";
import { notifyDuelInvite } from "@/lib/push/notify";

/** Eigene Wettkämpfe. `today` ist der Kalendertag der App. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const query = parseQuery(request, todayQuerySchema);
  return json({ duels: await listDuels(auth.user.id, resolveToday(query.today)) });
});

/** Fordert ein anderes Konto zu einem Wettkampf heraus. Idempotent über die `id`. */
export const POST = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const input = await readJson(request, duelInputSchema);
  await enforceRateLimit(`duels:${auth.user.id}`, 60, 60 * 60);
  const { duel, created } = await createDuel(auth.user.id, input);
  if (created) {
    notifyDuelInvite({ id: duel.id, creatorId: auth.user.id, opponentId: input.opponentId });
  }
  return json({ duel }, { status: 201 });
});
