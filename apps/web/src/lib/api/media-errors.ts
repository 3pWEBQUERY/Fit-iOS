import { ApiError } from "@/lib/api/http";
import { MediaError } from "@/lib/media";

const STATUS: Record<MediaError["code"], number> = {
  unsupported_media_type: 415,
  payload_too_large: 413,
  not_found: 404,
  not_uploaded: 409,
  invalid_file: 422,
  storage_unavailable: 503,
};

/** Führt eine Medien-Operation aus und übersetzt ihre Fehler ins API-Format. */
export async function withMediaErrors<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof MediaError) {
      throw new ApiError(STATUS[error.code], error.code, error.message);
    }
    throw error;
  }
}
