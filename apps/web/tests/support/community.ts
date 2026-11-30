import { randomUUID } from "node:crypto";
import { expect, vi } from "vitest";
import { PUT as blockRoute } from "@/app/api/v1/blocks/[userId]/route";
import { POST as postRoute } from "@/app/api/v1/posts/route";
import { GET as pullRoute } from "@/app/api/v1/sync/pull/route";
import { POST as pushRoute } from "@/app/api/v1/sync/push/route";
import { POST as confirmRoute } from "@/app/api/v1/uploads/confirm/route";
import { POST as presignRoute } from "@/app/api/v1/uploads/presign/route";
import { DELETE as unfollowRoute, PUT as followRoute } from "@/app/api/v1/users/[id]/follow/route";
import { formatDay } from "@/lib/dates";
import * as apns from "@/lib/push/apns";
import { whenPushesSettled } from "@/lib/push/notify";
import type { PullResponse } from "@/lib/sync/pull";
import type { PushResult } from "@/lib/sync/push";
import { apiRequest, params, readBody, signUp } from "./api";

export const none = undefined as never;

export type Account = { token: string; userId: string };
export type Failure = { error: { code: string; message: string } };
export type Change = { entity: string; op: "upsert" | "delete"; id: string; data?: unknown };

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 2, 3, 4]);

/** Kalendertag relativ zum Serverdatum (UTC), z. B. `day(-1)` für gestern. */
export function day(offset = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return formatDay(date);
}

export async function push(token: string, changes: Change[]): Promise<PushResult[]> {
  const response = await pushRoute(
    apiRequest("POST", "/api/v1/sync/push", { token, body: { changes } }),
    none,
  );
  expect(response.status).toBe(200);
  return (await readBody<{ results: PushResult[] }>(response)).results;
}

export async function pull(token: string, cursor = "0"): Promise<PullResponse> {
  const response = await pullRoute(
    apiRequest("GET", `/api/v1/sync/pull?cursor=${cursor}`, { token }),
    none,
  );
  expect(response.status).toBe(200);
  return readBody<PullResponse>(response);
}

/** Legt ein Konto mit Anzeigename an. */
export async function member(displayName: string, profile: Record<string, unknown> = {}): Promise<Account> {
  const account = await signUp();
  const [result] = await push(account.token, [
    { entity: "profile", op: "upsert", id: account.userId, data: { displayName, ...profile } },
  ]);
  expect(result.status).toBe("applied");
  return account;
}

export function createPost(token: string, body: Record<string, unknown>): Promise<Response> {
  return postRoute(apiRequest("POST", "/api/v1/posts", { token, body }), none);
}

/** Veröffentlicht einen Textbeitrag und liefert seine ID. */
export async function share(token: string, text: string, extra: Record<string, unknown> = {}): Promise<string> {
  const id = randomUUID();
  const response = await createPost(token, { id, text, ...extra });
  expect(response.status).toBe(201);
  return id;
}

export function follow(account: Account, targetId: string): Promise<Response> {
  return followRoute(
    apiRequest("PUT", `/api/v1/users/${targetId}/follow`, { token: account.token }),
    params({ id: targetId }),
  );
}

export function unfollow(account: Account, targetId: string): Promise<Response> {
  return unfollowRoute(
    apiRequest("DELETE", `/api/v1/users/${targetId}/follow`, { token: account.token }),
    params({ id: targetId }),
  );
}

export function block(account: Account, targetId: string): Promise<Response> {
  return blockRoute(
    apiRequest("PUT", `/api/v1/blocks/${targetId}`, { token: account.token }),
    params({ userId: targetId }),
  );
}

export async function uploadImage(token: string, purpose: string): Promise<string> {
  const presigned = await presignRoute(
    apiRequest("POST", "/api/v1/uploads/presign", {
      token,
      body: { contentType: "image/jpeg", sizeBytes: JPEG.length, purpose },
    }),
    none,
  );
  expect(presigned.status).toBe(201);
  const ticket = await readBody<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>(
    presigned,
  );
  await fetch(ticket.uploadUrl, { method: "PUT", headers: ticket.headers, body: JPEG });
  const confirmed = await confirmRoute(
    apiRequest("POST", "/api/v1/uploads/confirm", { token, body: { mediaId: ticket.mediaId } }),
    none,
  );
  expect(confirmed.status).toBe(200);
  return ticket.mediaId;
}

export type SentPush = { token: string; payload: apns.PushPayload };

/**
 * Ersetzt den Versand an APNs und sammelt, was gesendet würde. `settle` wartet
 * auf den Versand, der nach der API-Antwort im Hintergrund läuft.
 */
export function capturePushes(outcome: (token: string) => apns.PushOutcome = () => ({ ok: true })) {
  const sent: SentPush[] = [];
  vi.spyOn(apns, "isPushConfigured").mockReturnValue(true);
  vi.spyOn(apns.pushSender, "send").mockImplementation(async (target, payload) => {
    sent.push({ token: target.token, payload });
    return outcome(target.token);
  });
  return {
    sent,
    settle: async () => {
      await whenPushesSettled();
      return sent;
    },
    clear: () => {
      sent.length = 0;
    },
  };
}
