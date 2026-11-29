import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { storageEnv } from "@/lib/env";

/** Erlaubte Bildformate für Uploads und ihre Dateiendungen. */
export const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
} as const;

export type AllowedImageType = keyof typeof ALLOWED_IMAGE_TYPES;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_URL_TTL_SECONDS = 5 * 60;
export const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

export function isAllowedImageType(value: string): value is AllowedImageType {
  return Object.hasOwn(ALLOWED_IMAGE_TYPES, value);
}

let cachedClient: S3Client | undefined;

function client(): S3Client {
  if (!cachedClient) {
    const config = storageEnv();
    cachedClient = new S3Client({
      region: config.REGION,
      endpoint: config.ENDPOINT,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: config.ACCESS_KEY_ID,
        secretAccessKey: config.SECRET_ACCESS_KEY,
      },
    });
  }
  return cachedClient;
}

/** Nur für Tests: verwirft den zwischengespeicherten Client. */
export function resetStorageClient(): void {
  cachedClient = undefined;
}

/**
 * Presigned PUT-URL für den direkten Upload. Content-Type und Content-Length
 * sind Teil der Signatur: Der Client muss genau die angekündigte Datei senden.
 */
export async function presignUpload(input: {
  key: string;
  contentType: AllowedImageType;
  sizeBytes: number;
}): Promise<{ url: string; headers: Record<string, string>; expiresIn: number }> {
  const command = new PutObjectCommand({
    Bucket: storageEnv().BUCKET,
    Key: input.key,
    ContentType: input.contentType,
    ContentLength: input.sizeBytes,
  });
  const url = await getSignedUrl(client(), command, {
    expiresIn: UPLOAD_URL_TTL_SECONDS,
    signableHeaders: new Set(["content-type", "content-length"]),
  });
  return {
    url,
    headers: { "Content-Type": input.contentType },
    expiresIn: UPLOAD_URL_TTL_SECONDS,
  };
}

/** Kurzlebige presigned GET-URL für die Auslieferung über /api/media/[id]. */
export async function presignDownload(key: string, contentType?: string): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: storageEnv().BUCKET,
    Key: key,
    ResponseContentType: contentType,
    ResponseCacheControl: "private, max-age=300",
  });
  return getSignedUrl(client(), command, { expiresIn: DOWNLOAD_URL_TTL_SECONDS });
}

export type StoredObjectInfo = { sizeBytes: number; contentType: string | undefined };

/** Metadaten eines Objekts oder `null`, wenn es nicht existiert. */
export async function headObject(key: string): Promise<StoredObjectInfo | null> {
  try {
    const result = await client().send(
      new HeadObjectCommand({ Bucket: storageEnv().BUCKET, Key: key }),
    );
    return { sizeBytes: result.ContentLength ?? 0, contentType: result.ContentType };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** Liest die ersten Bytes eines Objekts (für die Prüfung der Dateisignatur). */
export async function readObjectPrefix(key: string, length: number): Promise<Uint8Array> {
  const result = await client().send(
    new GetObjectCommand({
      Bucket: storageEnv().BUCKET,
      Key: key,
      Range: `bytes=0-${length - 1}`,
    }),
  );
  if (!result.Body) return new Uint8Array();
  const bytes = await result.Body.transformToByteArray();
  return bytes.subarray(0, length);
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  await client().send(
    new PutObjectCommand({
      Bucket: storageEnv().BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

export async function deleteObject(key: string): Promise<void> {
  await client().send(new DeleteObjectCommand({ Bucket: storageEnv().BUCKET, Key: key }));
}

/** Prüft, ob der Bucket mit den konfigurierten Zugangsdaten erreichbar ist. */
export async function checkBucket(): Promise<void> {
  await client().send(new HeadBucketCommand({ Bucket: storageEnv().BUCKET }));
}

/**
 * Erlaubt dem Admin (Browser) den direkten Upload per presigned PUT.
 * Die iOS-App braucht kein CORS.
 */
export async function configureBucketCors(allowedOrigins: string[]): Promise<void> {
  await client().send(
    new PutBucketCorsCommand({
      Bucket: storageEnv().BUCKET,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedMethods: ["PUT"],
            AllowedOrigins: allowedOrigins,
            AllowedHeaders: ["*"],
            MaxAgeSeconds: 3000,
          },
        ],
      },
    }),
  );
}

function isNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    candidate.name === "NotFound" ||
    candidate.name === "NoSuchKey" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

/**
 * Erkennt das Bildformat anhand der Dateisignatur. Schützt davor, dass unter
 * einem Bild-Content-Type etwas anderes (z. B. HTML) hochgeladen wird.
 */
export function sniffImageType(bytes: Uint8Array): AllowedImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 12) {
    const ascii = (start: number, end: number) =>
      String.fromCharCode(...bytes.subarray(start, end));
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
    if (ascii(4, 8) === "ftyp") {
      const brand = ascii(8, 12);
      if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) {
        return "image/heic";
      }
    }
  }
  return null;
}
