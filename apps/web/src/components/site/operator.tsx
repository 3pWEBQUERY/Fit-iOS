import { connection } from "next/server";
import { Skeleton } from "@/components/ui/skeleton";
import { APP_NAME } from "@/lib/brand";
import { getSiteSettings, type SiteSettings } from "@/lib/site-settings";

async function loadSettings(): Promise<SiteSettings | null> {
  await connection();
  try {
    return await getSiteSettings();
  } catch (error) {
    console.error("Betreiberangaben nicht lesbar", error);
    return null;
  }
}

/**
 * Betreiberangaben aus den Site-Einstellungen (Admin → Einstellungen).
 * Es wird nur angezeigt, was hinterlegt ist.
 */
export async function OperatorDetails() {
  const settings = await loadSettings();
  const email = settings?.contactEmail ?? null;
  const name = settings?.operatorName ?? null;
  const address = settings?.operatorAddress ?? null;

  return (
    <address className="mt-3 space-y-1 not-italic text-muted-foreground">
      <p className="!mt-0 font-medium text-foreground">{name ?? `Betreiberin von ${APP_NAME}`}</p>
      {address
        ? address.split("\n").map((line) => (
            <p key={line} className="!mt-0">
              {line}
            </p>
          ))
        : null}
      {email ? (
        <p className="!mt-0">
          E-Mail: <a href={`mailto:${email}`}>{email}</a>
        </p>
      ) : null}
    </address>
  );
}

/** Kontaktadresse als Link, z. B. für Datenschutzanfragen. */
export async function ContactEmailLink() {
  const settings = await loadSettings();
  const email = settings?.contactEmail;
  if (!email) return <span>die im Impressum genannte Adresse</span>;
  return <a href={`mailto:${email}`}>{email}</a>;
}

export function OperatorFallback() {
  return (
    <div className="mt-3 space-y-2" aria-busy="true">
      <Skeleton className="h-5 w-56" />
      <Skeleton className="h-5 w-64" />
    </div>
  );
}
