import { authenticate, handle, readJson } from "@/lib/api/http";
import {
  pushDeviceRemovalSchema,
  pushDeviceSchema,
  registerPushDevice,
  removePushDevice,
} from "@/lib/push/notify";

/** Registriert dieses Gerät für Push-Mitteilungen (idempotent über das Token). */
export const PUT = handle(async (request: Request) => {
  const auth = await authenticate(request, { scope: "push-device", limitPerMinute: 30 });
  const body = await readJson(request, pushDeviceSchema);
  await registerPushDevice(auth.user.id, body);
  return new Response(null, { status: 204 });
});

/** Meldet dieses Gerät von Push-Mitteilungen ab. */
export const DELETE = handle(async (request: Request) => {
  const auth = await authenticate(request, {
    scope: "push-device",
    limitPerMinute: 30,
    allowBlocked: true,
  });
  const body = await readJson(request, pushDeviceRemovalSchema);
  await removePushDevice(auth.user.id, body.token);
  return new Response(null, { status: 204 });
});
