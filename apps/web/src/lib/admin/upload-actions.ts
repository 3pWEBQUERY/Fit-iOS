"use server";

import { requireAdmin } from "@/lib/auth/admin";
import { db } from "@/lib/db";
import { searchFoods } from "@/lib/foods";
import { confirmUpload, createUpload, MediaError } from "@/lib/media";
import { isUuid } from "@/lib/uuid";

export type AdminUploadTicket =
  | { ok: true; mediaId: string; uploadUrl: string; headers: Record<string, string> }
  | { ok: false; message: string };

/** Schritt 1 des Bild-Uploads im Admin: presigned PUT-URL. */
export async function adminPresignUpload(input: {
  contentType: string;
  sizeBytes: number;
}): Promise<AdminUploadTicket> {
  const { admin } = await requireAdmin();
  try {
    const ticket = await createUpload({
      owner: { adminUserId: admin.id },
      contentType: String(input.contentType),
      sizeBytes: Number(input.sizeBytes),
      access: "PRIVATE",
    });
    return { ok: true, mediaId: ticket.mediaId, uploadUrl: ticket.uploadUrl, headers: ticket.headers };
  } catch (error) {
    if (error instanceof MediaError) return { ok: false, message: error.message };
    throw error;
  }
}

/** Schritt 2: Upload bestätigen. Erst danach ist das Bild verwendbar. */
export async function adminConfirmUpload(
  mediaId: string,
): Promise<{ ok: true; mediaId: string } | { ok: false; message: string }> {
  const { admin } = await requireAdmin();
  if (!isUuid(mediaId)) return { ok: false, message: "Ungültige Upload-ID." };
  try {
    const media = await confirmUpload({ mediaId, owner: { adminUserId: admin.id } });
    return { ok: true, mediaId: media.id };
  } catch (error) {
    if (error instanceof MediaError) return { ok: false, message: error.message };
    throw error;
  }
}

export type FoodOption = {
  id: string;
  name: string;
  brand: string | null;
  kcal: number | null;
  source: string;
  verified: boolean;
};

/**
 * Lebensmittelsuche für den Auswahldialog im Admin. Mit `userId` werden
 * zusätzlich die eigenen Lebensmittel dieser Person durchsucht.
 */
export async function adminSearchFoods(query: string, userId: string | null): Promise<FoodOption[]> {
  await requireAdmin();
  const foods = await searchFoods(userId && isUuid(userId) ? userId : null, String(query), 20, db);
  return foods.map((food) => ({
    id: food.id,
    name: food.name,
    brand: food.brand,
    kcal: food.kcal,
    source: food.source,
    verified: food.verified,
  }));
}
