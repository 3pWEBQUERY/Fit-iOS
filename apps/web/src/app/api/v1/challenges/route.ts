import { z } from "zod";
import { authenticate, handle, json, parseQuery } from "@/lib/api/http";
import { listChallenges } from "@/lib/community";
import { daySchema, todayInZurich } from "@/lib/dates";

const querySchema = z.object({ today: daySchema.optional() });

/** Challenges mit eigenem Fortschritt. `today` ist der Kalendertag der App. */
export const GET = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "community" });
  const query = parseQuery(request, querySchema);
  const challenges = await listChallenges(auth.user.id, query.today ?? todayInZurich());
  return json({ challenges });
});
