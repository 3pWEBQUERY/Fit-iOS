import { randomUUID } from "node:crypto";
import type { Media, MediaAccess } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isStorageConfigured } from "@/lib/env";
import {
  ALLOWED_IMAGE_TYPES,
  MAX_UPLOAD_BYTES,
  deleteObject,
  headObject,
  isAllowedImageType,
  presignUpload,
  readObjectPrefix,
  sniffImageType,
  type AllowedImageType,
} from "@/lib/storage";

export class MediaError extends Error {
  constructor(
    readonly code:
      | "unsupported_media_type"
      | "payload_too_large"
      | "not_found"
      | "not_uploaded"
      | "invalid_file"
      | "storage_unavailable",
    message: string,
  ) {
    super(message);
    this.name = "MediaError";
  }
}

export type MediaOwner = { userId: string } | { adminUserId: string };

export type UploadTicket = {
  mediaId: string;
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresIn: number;
};

/**
 * Schritt 1 des Uploads: legt eine `Media`-Zeile im Status PENDING an und
 * stellt eine presigned PUT-URL aus. Nur JPEG/PNG/WebP/HEIC bis 10 MB.
 */
export async function createUpload(input: {
  owner: MediaOwner;
  contentType: string;
  sizeBytes: number;
  access: MediaAccess;
  mediaId?: string;
}): Promise<UploadTicket> {
  if (!isStorageConfigured()) {
    throw new MediaError("storage_unavailable", "Der Bildspeicher ist nicht konfiguriert.");
  }
  if (!isAllowedImageType(input.contentType)) {
    throw new MediaError(
      "unsupported_media_type",
      "Erlaubt sind nur JPEG, PNG, WebP und HEIC.",
    );
  }
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    throw new MediaError("invalid_file", "Die Dateigrösse fehlt.");
  }
  if (input.sizeBytes > MAX_UPLOAD_BYTES) {
    throw new MediaError("payload_too_large", "Das Bild darf höchstens 10 MB gross sein.");
  }

  const mediaId = input.mediaId ?? randomUUID();
  const extension = ALLOWED_IMAGE_TYPES[input.contentType];
  const prefix = "userId" in input.owner ? `u/${input.owner.userId}` : "a";
  const key = `${prefix}/${mediaId}.${extension}`;

  const existing = await db.media.findUnique({ where: { id: mediaId } });
  if (existing) {
    // Wiederholter Presign für denselben, noch nicht bestätigten Upload.
    const sameOwner =
      "userId" in input.owner
        ? existing.userId === input.owner.userId
        : existing.adminUserId === input.owner.adminUserId;
    if (!sameOwner || existing.status !== "PENDING") {
      throw new MediaError("invalid_file", "Diese Upload-ID ist bereits vergeben.");
    }
    await db.media.update({
      where: { id: mediaId },
      data: { key, contentType: input.contentType, sizeBytes: input.sizeBytes, access: input.access },
    });
  } else {
    await db.media.create({
      data: {
        id: mediaId,
        key,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        access: input.access,
        status: "PENDING",
        userId: "userId" in input.owner ? input.owner.userId : null,
        adminUserId: "adminUserId" in input.owner ? input.owner.adminUserId : null,
      },
    });
  }

  const presigned = await presignUpload({
    key,
    contentType: input.contentType as AllowedImageType,
    sizeBytes: input.sizeBytes,
  });
  return {
    mediaId,
    uploadUrl: presigned.url,
    method: "PUT",
    headers: presigned.headers,
    expiresIn: presigned.expiresIn,
  };
}

/**
 * Schritt 2: prüft, dass die Datei im Bucket liegt, die Grösse stimmt und die
 * Dateisignatur zum angekündigten Bildformat passt. Erst dann wird die
 * `Media`-Zeile READY. Ungültige Dateien werden sofort wieder gelöscht.
 */
export async function confirmUpload(input: { mediaId: string; owner: MediaOwner }): Promise<Media> {
  const media = await db.media.findUnique({ where: { id: input.mediaId } });
  const sameOwner =
    media &&
    ("userId" in input.owner
      ? media.userId === input.owner.userId
      : media.adminUserId === input.owner.adminUserId);
  if (!media || !sameOwner || media.deletedAt) {
    throw new MediaError("not_found", "Der Upload wurde nicht gefunden.");
  }
  if (media.status === "READY") return media;

  const stored = await headObject(media.key);
  if (!stored) {
    throw new MediaError("not_uploaded", "Die Datei wurde noch nicht hochgeladen.");
  }

  const reject = async (code: "payload_too_large" | "invalid_file", message: string) => {
    await deleteObject(media.key).catch(() => undefined);
    await db.media.delete({ where: { id: media.id } }).catch(() => undefined);
    throw new MediaError(code, message);
  };

  if (stored.sizeBytes > MAX_UPLOAD_BYTES) {
    await reject("payload_too_large", "Das Bild darf höchstens 10 MB gross sein.");
  }
  const sniffed = sniffImageType(await readObjectPrefix(media.key, 16));
  if (!sniffed || sniffed !== media.contentType) {
    await reject("invalid_file", "Die Datei ist kein gültiges Bild im angegebenen Format.");
  }

  return db.media.update({
    where: { id: media.id },
    data: { status: "READY", sizeBytes: stored.sizeBytes, confirmedAt: new Date() },
  });
}

export type MediaViewer = { kind: "admin" } | { kind: "user"; userId: string };

/** Zugriffsregel für `/api/media/[id]`. */
export function canViewMedia(media: Media, viewer: MediaViewer): boolean {
  if (media.deletedAt || media.status !== "READY") return false;
  if (viewer.kind === "admin") return true;
  if (media.userId === viewer.userId) return true;
  return media.access === "AUTHENTICATED";
}

/** Entfernt ein Bild: Zeile als gelöscht markieren, Objekt aus dem Bucket löschen. */
export async function removeMedia(mediaId: string): Promise<void> {
  const media = await db.media.findUnique({ where: { id: mediaId } });
  if (!media || media.deletedAt) return;
  await db.media.update({ where: { id: mediaId }, data: { deletedAt: new Date() } });
  if (isStorageConfigured()) {
    await deleteObject(media.key).catch((error) => {
      console.error(`Objekt ${media.key} konnte nicht gelöscht werden`, error);
    });
  }
}

/** Bilder, an denen keine Zeile mehr hängt. */
const UNREFERENCED = {
  deletedAt: null,
  foods: { none: {} },
  recipes: { none: {} },
  foodEntries: { none: {} },
  exercises: { none: {} },
  guides: { none: {} },
  posts: { none: {} },
  challenges: { none: {} },
  avatarOf: { none: {} },
} as const;

/** Entfernt ein Bild, sofern nichts mehr darauf verweist (z. B. ein ersetztes Profilbild). */
export async function removeMediaIfUnreferenced(mediaId: string): Promise<void> {
  const orphan = await db.media.findFirst({
    where: { id: mediaId, ...UNREFERENCED },
    select: { id: true },
  });
  if (orphan) await removeMedia(orphan.id);
}

const ORPHAN_AFTER_DAYS = 7;

/**
 * Entfernt Uploads, die seit einer Woche an keiner Zeile hängen (abgebrochene
 * Formulare, nie bestätigte Uploads). Läuft im Pre-Deploy-Schritt.
 */
export async function cleanupOrphanMedia(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ORPHAN_AFTER_DAYS * 24 * 60 * 60 * 1000);
  const orphans = await db.media.findMany({
    where: { ...UNREFERENCED, createdAt: { lt: cutoff } },
    select: { id: true },
    take: 500,
  });
  for (const orphan of orphans) await removeMedia(orphan.id);
  return orphans.length;
}
