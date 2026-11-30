import { connection } from "next/server";
import { WaitlistForm } from "@/components/site/waitlist-form";
import { Skeleton } from "@/components/ui/skeleton";
import { APP_NAME } from "@/lib/brand";
import { getSiteSettings } from "@/lib/site-settings";

function isAppStoreUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith("apple.com");
  } catch {
    return false;
  }
}

/**
 * Zeigt den App-Store-Link aus den Site-Einstellungen. Solange keiner gesetzt
 * ist (oder die Datenbank nicht erreichbar ist), erscheint die Warteliste.
 */
export async function DownloadPanel() {
  await connection();
  let appStoreUrl: string | null = null;
  try {
    appStoreUrl = (await getSiteSettings()).appStoreUrl;
  } catch (error) {
    console.error("Download-Bereich: Site-Einstellungen nicht lesbar", error);
  }

  if (isAppStoreUrl(appStoreUrl)) {
    return (
      <div className="flex flex-col items-center gap-4">
        <a
          href={appStoreUrl}
          rel="noopener noreferrer"
          className="inline-flex h-14 items-center gap-3 rounded-2xl bg-foreground px-6 text-background transition-opacity hover:opacity-90"
        >
          <svg viewBox="0 0 24 24" className="size-7" fill="currentColor" aria-hidden="true">
            <path d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.62-1.7-3.19-1.73-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.11 8.79.73 1.06 1.6 2.25 2.75 2.21 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.71.71 2.88.69 1.19-.02 1.94-1.08 2.67-2.15.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.31-.89-2.33-3.54ZM14.2 6.13c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.7-.93 2.7.98.08 1.98-.5 2.59-1.24Z" />
          </svg>
          <span className="text-left leading-tight">
            <span className="block text-xs opacity-80">Laden im</span>
            <span className="block text-lg font-semibold">App Store</span>
          </span>
        </a>
        <p className="text-sm text-muted-foreground">
          {APP_NAME} läuft auf dem iPhone ab iOS 17. Kostenlos, ohne Werbung.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <p className="mb-5 text-muted-foreground">
        {APP_NAME} ist noch nicht im App Store. Trag dich ein und du erfährst als Erste oder Erster,
        wenn es losgeht.
      </p>
      <WaitlistForm />
    </div>
  );
}

export function DownloadPanelFallback() {
  return (
    <div className="mx-auto max-w-xl space-y-4" aria-busy="true" aria-label="Download-Bereich lädt">
      <Skeleton className="mx-auto h-5 w-4/5" />
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}
