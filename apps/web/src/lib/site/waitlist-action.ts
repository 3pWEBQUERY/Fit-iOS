"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { opaqueKey } from "@/lib/auth/tokens";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";

export type WaitlistState =
  | { status: "idle" }
  | { status: "success" }
  | {
      status: "error";
      message: string;
      fieldErrors?: { email?: string; consent?: string };
      /** Eingaben, damit das Formular nach einem Fehler nicht leer ist. */
      values?: { email: string; consent: boolean };
    };

const schema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Bitte gib deine E-Mail-Adresse ein.")
    .max(254, "Die E-Mail-Adresse ist zu lang.")
    .pipe(z.email("Bitte gib eine gültige E-Mail-Adresse ein.")),
  consent: z.literal("on", "Bitte stimme der Speicherung deiner E-Mail-Adresse zu."),
});

/** Trägt eine E-Mail-Adresse in die Warteliste ein (Speicherung in Postgres). */
export async function joinWaitlist(
  _previous: WaitlistState,
  formData: FormData,
): Promise<WaitlistState> {
  // Honeypot: Menschen sehen und füllen dieses Feld nicht.
  if (String(formData.get("website") ?? "").length > 0) {
    return { status: "success" };
  }

  const values = {
    email: String(formData.get("email") ?? "").slice(0, 254),
    consent: formData.get("consent") === "on",
  };
  const parsed = schema.safeParse({
    email: formData.get("email") ?? "",
    consent: formData.get("consent") ?? "",
  });
  if (!parsed.success) {
    const errors = z.flattenError(parsed.error).fieldErrors;
    return {
      status: "error",
      message: "Bitte prüfe deine Angaben.",
      fieldErrors: { email: errors.email?.[0], consent: errors.consent?.[0] },
      values,
    };
  }

  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  const client = opaqueKey(forwarded || requestHeaders.get("x-real-ip") || "unknown");
  const limit = await consumeRateLimit(`waitlist:${client}`, 5, 60 * 60);
  if (!limit.allowed) {
    return {
      status: "error",
      message: "Zu viele Anmeldungen von diesem Anschluss. Bitte versuche es später noch einmal.",
      values,
    };
  }

  try {
    // Bereits eingetragene Adressen werden nicht verraten: gleiche Antwort.
    await db.waitlistSignup.upsert({
      where: { email: parsed.data.email },
      update: {},
      create: { email: parsed.data.email, consentAt: new Date(), source: "landing" },
    });
  } catch (error) {
    console.error("Warteliste: Speichern fehlgeschlagen", error);
    return {
      status: "error",
      message: "Das hat nicht geklappt. Bitte versuche es in ein paar Minuten noch einmal.",
      values,
    };
  }
  return { status: "success" };
}
