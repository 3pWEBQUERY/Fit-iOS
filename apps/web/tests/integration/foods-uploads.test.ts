import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as mediaRoute } from "@/app/api/media/[id]/route";
import { GET as barcodeRoute } from "@/app/api/v1/foods/barcode/[code]/route";
import { POST as createFood } from "@/app/api/v1/foods/route";
import { GET as searchRoute } from "@/app/api/v1/foods/search/route";
import { POST as confirmRoute } from "@/app/api/v1/uploads/confirm/route";
import { POST as presignRoute } from "@/app/api/v1/uploads/presign/route";
import { db, disconnectDb } from "@/lib/db";
import { headObject, sniffImageType } from "@/lib/storage";
import { offFoodId } from "@/lib/uuid";
import { apiRequest, params, readBody, signUp } from "../support/api";
import { resetDatabase } from "../support/db";

const none = undefined as never;

// Kleinstes gültiges JPEG-Gerüst (Signatur + etwas Nutzlast).
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 1, 2, 3, 4, 5, 6, 7, 8]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 1, 2, 3, 4]);

type Ticket = { mediaId: string; uploadUrl: string; headers: Record<string, string> };

async function presign(token: string, body: Record<string, unknown>) {
  return presignRoute(apiRequest("POST", "/api/v1/uploads/presign", { token, body }), none);
}

async function upload(token: string, bytes: Uint8Array<ArrayBuffer>, contentType = "image/jpeg", purpose = "foodEntry") {
  const response = await presign(token, { contentType, sizeBytes: bytes.length, purpose });
  expect(response.status).toBe(201);
  const ticket = await readBody<Ticket>(response);
  const put = await fetch(ticket.uploadUrl, { method: "PUT", headers: ticket.headers, body: bytes });
  expect(put.ok).toBe(true);
  return ticket;
}

async function confirm(token: string, mediaId: string) {
  return confirmRoute(apiRequest("POST", "/api/v1/uploads/confirm", { token, body: { mediaId } }), none);
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await disconnectDb();
});

describe("Lebensmittel", () => {
  async function seedFoods(ownerId: string, strangerId: string) {
    await db.food.createMany({
      data: [
        { id: randomUUID(), source: "ADMIN", name: "Haferflocken zart", brand: "Migros", verified: true, kcal: 372, proteinG: 13.5, carbsG: 58.7, fatG: 7 },
        { id: randomUUID(), source: "ADMIN", name: "Hafermilch", brand: "Oatly", kcal: 46, proteinG: 1, carbsG: 6.7, fatG: 1.5 },
        { id: randomUUID(), source: "CUSTOM", userId: ownerId, name: "Hafer-Porridge nach Hausart", kcal: 110, proteinG: 4, carbsG: 16, fatG: 3 },
        { id: randomUUID(), source: "CUSTOM", userId: strangerId, name: "Hafergeheimnis", kcal: 1, proteinG: 1, carbsG: 1, fatG: 1 },
        { id: randomUUID(), source: "ADMIN", name: "Gelöschter Hafer", deletedAt: new Date(), kcal: 1, proteinG: 1, carbsG: 1, fatG: 1 },
        { id: randomUUID(), source: "ADMIN", name: "Poulet-Brust", brand: "Optigal", kcal: 105, proteinG: 23, carbsG: 0, fatG: 1.5 },
      ],
    });
  }

  it("findet eigene und globale Lebensmittel, aber keine fremden oder gelöschten", async () => {
    const me = await signUp();
    const stranger = await signUp();
    await seedFoods(me.userId, stranger.userId);

    const response = await searchRoute(apiRequest("GET", "/api/v1/foods/search?q=hafer", { token: me.token }), none);
    expect(response.status).toBe(200);
    const { foods } = await readBody<{ foods: { name: string; owned: boolean }[] }>(response);
    const names = foods.map((food) => food.name);
    expect(names).toContain("Haferflocken zart");
    expect(names).toContain("Hafermilch");
    expect(names).toContain("Hafer-Porridge nach Hausart");
    expect(names).not.toContain("Hafergeheimnis");
    expect(names).not.toContain("Gelöschter Hafer");
    expect(names).not.toContain("Poulet-Brust");
    // Eigene Lebensmittel stehen vor fremden Treffern mit gleichem Anfang.
    expect(foods[0].owned).toBe(true);
  });

  it("verzeiht Tippfehler dank Trigramm-Suche und findet Marken", async () => {
    const me = await signUp();
    await seedFoods(me.userId, (await signUp()).userId);
    const typo = await searchRoute(apiRequest("GET", "/api/v1/foods/search?q=haferfloken", { token: me.token }), none);
    expect((await readBody<{ foods: { name: string }[] }>(typo)).foods.map((food) => food.name)).toContain(
      "Haferflocken zart",
    );
    const brand = await searchRoute(apiRequest("GET", "/api/v1/foods/search?q=optigal", { token: me.token }), none);
    expect((await readBody<{ foods: { name: string }[] }>(brand)).foods[0].name).toBe("Poulet-Brust");
    const short = await searchRoute(apiRequest("GET", "/api/v1/foods/search?q=h", { token: me.token }), none);
    expect((await readBody<{ foods: unknown[] }>(short)).foods).toHaveLength(0);
  });

  it("speichert OFF-Snapshots über POST /foods und findet sie per Barcode", async () => {
    const me = await signUp();
    const barcode = "7610200337450";
    const missing = await barcodeRoute(
      apiRequest("GET", `/api/v1/foods/barcode/${barcode}`, { token: me.token }),
      params({ code: barcode }),
    );
    expect(missing.status).toBe(404);

    const body = { id: offFoodId(barcode), source: "OFF", barcode, name: "Ovomaltine Crunchy Cream", kcal: 545, proteinG: 3.6, carbsG: 61, fatG: 31 };
    const created = await createFood(apiRequest("POST", "/api/v1/foods", { token: me.token, body }), none);
    expect(created.status).toBe(200);
    // Idempotent.
    expect((await createFood(apiRequest("POST", "/api/v1/foods", { token: me.token, body }), none)).status).toBe(200);
    expect(await db.food.count()).toBe(1);

    const other = await signUp();
    const found = await barcodeRoute(
      apiRequest("GET", `/api/v1/foods/barcode/${barcode}`, { token: other.token }),
      params({ code: barcode }),
    );
    expect(found.status).toBe(200);
    expect((await readBody<{ food: { source: string; name: string } }>(found)).food).toMatchObject({
      source: "OFF",
      name: "Ovomaltine Crunchy Cream",
    });

    const invalid = await barcodeRoute(
      apiRequest("GET", "/api/v1/foods/barcode/abc", { token: me.token }),
      params({ code: "abc" }),
    );
    expect(invalid.status).toBe(400);
  });
});

describe("Uploads", () => {
  it("erkennt Bildformate an der Dateisignatur", () => {
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(new TextEncoder().encode("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("0000ftypheic0000"))).toBe("image/heic");
    expect(sniffImageType(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
  });

  it("signiert Content-Type und Content-Length in der Upload-URL", async () => {
    const { token } = await signUp();
    const response = await presign(token, { contentType: "image/jpeg", sizeBytes: JPEG.length, purpose: "foodEntry" });
    const ticket = await readBody<Ticket>(response);
    const signed = new URL(ticket.uploadUrl).searchParams.get("X-Amz-SignedHeaders") ?? "";
    expect(signed.split(";")).toEqual(expect.arrayContaining(["content-length", "content-type", "host"]));
    expect(new URL(ticket.uploadUrl).searchParams.get("X-Amz-Expires")).toBe("300");
  });

  it("führt presign, direkten Upload und confirm zu einem verwendbaren Bild", async () => {
    const { token, userId } = await signUp();
    const ticket = await upload(token, JPEG);

    const pending = await db.media.findUniqueOrThrow({ where: { id: ticket.mediaId } });
    expect(pending.status).toBe("PENDING");
    expect(pending.key).toBe(`u/${userId}/${ticket.mediaId}.jpg`);

    const confirmed = await confirm(token, ticket.mediaId);
    expect(confirmed.status).toBe(200);
    const media = await db.media.findUniqueOrThrow({ where: { id: ticket.mediaId } });
    expect(media.status).toBe("READY");
    expect(media.sizeBytes).toBe(JPEG.length);
    expect(media.access).toBe("PRIVATE");
    // Wiederholtes Bestätigen ist unschädlich.
    expect((await confirm(token, ticket.mediaId)).status).toBe(200);
  });

  it("lehnt falsche Formate und zu grosse Dateien schon beim Presign ab", async () => {
    const { token } = await signUp();
    const pdf = await presign(token, { contentType: "application/pdf", sizeBytes: 1000, purpose: "foodEntry" });
    expect(pdf.status).toBe(415);
    const svg = await presign(token, { contentType: "image/svg+xml", sizeBytes: 1000, purpose: "foodEntry" });
    expect(svg.status).toBe(415);
    const huge = await presign(token, { contentType: "image/jpeg", sizeBytes: 10 * 1024 * 1024 + 1, purpose: "foodEntry" });
    expect(huge.status).toBe(413);
    expect(await db.media.count()).toBe(0);
  });

  it("verwirft Dateien, deren Inhalt nicht zum angegebenen Format passt", async () => {
    const { token } = await signUp();
    const html = new TextEncoder().encode("<html><script>alert('x')</script></html>");
    const ticket = await upload(token, html, "image/jpeg");
    const media = await db.media.findUniqueOrThrow({ where: { id: ticket.mediaId } });

    const response = await confirm(token, ticket.mediaId);
    expect(response.status).toBe(422);
    expect(await db.media.findUnique({ where: { id: ticket.mediaId } })).toBeNull();
    expect(await headObject(media.key)).toBeNull();
  });

  it("bestätigt nichts, was nicht hochgeladen wurde oder jemand anderem gehört", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const response = await presign(alice.token, { contentType: "image/png", sizeBytes: PNG.length, purpose: "food" });
    const ticket = await readBody<Ticket>(response);
    expect((await confirm(alice.token, ticket.mediaId)).status).toBe(409);
    expect((await confirm(bob.token, ticket.mediaId)).status).toBe(404);
  });

  it("liefert Bilder nur an Berechtigte und leitet auf eine presigned URL um", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const ticket = await upload(alice.token, JPEG);
    await confirm(alice.token, ticket.mediaId);
    const path = `/api/media/${ticket.mediaId}`;

    const anonymous = await mediaRoute(apiRequest("GET", path), params({ id: ticket.mediaId }));
    expect(anonymous.status).toBe(401);
    const foreign = await mediaRoute(apiRequest("GET", path, { token: bob.token }), params({ id: ticket.mediaId }));
    expect(foreign.status).toBe(404);

    const own = await mediaRoute(apiRequest("GET", path, { token: alice.token }), params({ id: ticket.mediaId }));
    expect(own.status).toBe(302);
    const location = own.headers.get("location") ?? "";
    expect(location).toContain("X-Amz-Signature=");
    expect(new URL(location).searchParams.get("X-Amz-Expires")).toBe("300");
    const download = await fetch(location);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(JPEG);

    const asJson = await mediaRoute(
      apiRequest("GET", `${path}?format=json`, { token: alice.token }),
      params({ id: ticket.mediaId }),
    );
    expect(asJson.status).toBe(200);
    expect((await readBody<{ url: string }>(asJson)).url).toContain("X-Amz-Signature=");
  });

  it("macht Community-Bilder für alle angemeldeten Mitglieder sichtbar", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const ticket = await upload(alice.token, PNG, "image/png", "post");
    await confirm(alice.token, ticket.mediaId);
    const response = await mediaRoute(
      apiRequest("GET", `/api/media/${ticket.mediaId}`, { token: bob.token }),
      params({ id: ticket.mediaId }),
    );
    expect(response.status).toBe(302);
  });

  it("verknüpft ein bestätigtes Bild per Sync mit einem Eintrag und lehnt fremde Bilder ab", async () => {
    const { POST: pushRoute } = await import("@/app/api/v1/sync/push/route");
    const alice = await signUp();
    const bob = await signUp();
    const ticket = await upload(alice.token, JPEG);
    await confirm(alice.token, ticket.mediaId);
    const data = { date: "2026-11-29", meal: "LUNCH", grams: 100, foodName: "Salat", kcal: 20, proteinG: 1, carbsG: 3, fatG: 0.2, imageId: ticket.mediaId };

    const ownId = randomUUID();
    const own = await pushRoute(
      apiRequest("POST", "/api/v1/sync/push", { token: alice.token, body: { changes: [{ entity: "foodEntry", op: "upsert", id: ownId, data }] } }),
      none,
    );
    expect((await readBody<{ results: { status: string }[] }>(own)).results[0].status).toBe("applied");
    expect((await db.foodEntry.findUniqueOrThrow({ where: { id: ownId } })).imageId).toBe(ticket.mediaId);

    const foreign = await pushRoute(
      apiRequest("POST", "/api/v1/sync/push", { token: bob.token, body: { changes: [{ entity: "foodEntry", op: "upsert", id: randomUUID(), data }] } }),
      none,
    );
    expect((await readBody<{ results: { status: string; code?: string }[] }>(foreign)).results[0]).toMatchObject({
      status: "rejected",
      code: "invalid_media",
    });
  });
});
