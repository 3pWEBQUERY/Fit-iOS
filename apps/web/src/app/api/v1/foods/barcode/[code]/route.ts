import { ApiError, authenticate, handle, json } from "@/lib/api/http";
import { findFoodByBarcode } from "@/lib/foods";
import { serializeFood } from "@/lib/sync/serialize";
import { normalizeBarcode } from "@/lib/uuid";

/**
 * Barcode-Suche in der eigenen Datenbank. Bei 404 fragt die App danach
 * Open Food Facts ab und speichert den Treffer über POST /foods.
 */
export const GET = handle<RouteContext<"/api/v1/foods/barcode/[code]">>(async (request, context) => {
  const auth = await authenticate(request, { scope: "food-search", limitPerMinute: 240 });
  const { code } = await context.params;
  if (!normalizeBarcode(code)) {
    throw new ApiError(400, "bad_request", "Das ist kein gültiger Barcode.");
  }
  const food = await findFoodByBarcode(auth.user.id, code);
  if (!food) {
    throw new ApiError(404, "not_found", "Zu diesem Barcode ist kein Lebensmittel gespeichert.");
  }
  return json({ food: serializeFood(food) });
});
