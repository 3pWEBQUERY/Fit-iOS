import { z } from "zod";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Kalendertag `YYYY-MM-DD` → Date um 00:00 UTC (so speichert Prisma `@db.Date`). */
export function parseDay(value: string): Date {
  if (!DAY_PATTERN.test(value)) throw new Error(`Ungültiges Datum: ${value}`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || formatDay(date) !== value) {
    throw new Error(`Ungültiges Datum: ${value}`);
  }
  return date;
}

export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isValidDay(value: string): boolean {
  try {
    parseDay(value);
    return true;
  } catch {
    return false;
  }
}

/** Zod-Schema für einen Kalendertag als String. */
export const daySchema = z
  .string()
  .regex(DAY_PATTERN, "Datum im Format JJJJ-MM-TT erwartet")
  .refine(isValidDay, "Ungültiges Datum");

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/** Heutiger Kalendertag in der Zeitzone der Betreiberin (Admin-Auswertungen). */
export function todayInZurich(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Zurich",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const dateFormatter = new Intl.DateTimeFormat("de-CH", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

const dateTimeFormatter = new Intl.DateTimeFormat("de-CH", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Zurich",
});

/** Anzeige eines Kalendertags, z. B. 29.11.2026. */
export function displayDay(date: Date): string {
  return dateFormatter.format(date);
}

/** Anzeige eines Zeitpunkts in Schweizer Zeit, z. B. 29.11.2026, 10:30. */
export function displayDateTime(date: Date): string {
  return dateTimeFormatter.format(date);
}
