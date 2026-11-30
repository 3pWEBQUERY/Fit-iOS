import { POST as deviceSignUp } from "@/app/api/v1/auth/device/route";

export type Json = Record<string, unknown>;

let clientCounter = 0;

/** Baut eine Anfrage wie die iOS-App sie sendet. */
export function apiRequest(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; ip?: string } = {},
): Request {
  const headers = new Headers({ "user-agent": "Fit/1.0 (Test)" });
  if (options.token) headers.set("authorization", `Bearer ${options.token}`);
  headers.set("x-forwarded-for", options.ip ?? "203.0.113.10");
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers.set("content-type", "application/json");
  }
  return new Request(`http://localhost:3000${path}`, { method, headers, body });
}

/** Route-Kontext mit dynamischen Parametern (Next.js übergibt sie als Promise). */
export function params<T extends Record<string, string>>(value: T): { params: Promise<T> } {
  return { params: Promise.resolve(value) };
}

export async function readBody<T = Json>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

/** Legt wie beim ersten App-Start ein anonymes Konto an. */
export async function signUp(): Promise<{ token: string; userId: string }> {
  clientCounter += 1;
  const response = await deviceSignUp(
    apiRequest("POST", "/api/v1/auth/device", { ip: `198.51.100.${clientCounter % 250}` }),
    undefined as never,
  );
  if (response.status !== 201) {
    throw new Error(`Registrierung fehlgeschlagen: ${response.status} ${await response.text()}`);
  }
  const body = await readBody<{ token: string; profile: { id: string } }>(response);
  return { token: body.token, userId: body.profile.id };
}
