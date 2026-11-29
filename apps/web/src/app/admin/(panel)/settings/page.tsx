import type { Metadata } from "next";
import { InlineForm } from "@/components/admin/inline-form";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { changePassword, saveSettings } from "@/lib/admin/settings-actions";
import { requireAdmin } from "@/lib/auth/admin";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { getSiteSettings } from "@/lib/site-settings";

export const metadata: Metadata = { title: "Einstellungen" };

export default async function SettingsPage() {
  const { admin } = await requireAdmin();
  const settings = await getSiteSettings();

  return (
    <>
      <PageHeader
        title="Einstellungen"
        description="Angaben für Landing Page, Impressum und Datenschutzerklärung sowie dein Admin-Zugang."
      />

      <div className="max-w-2xl space-y-6">
        <section aria-labelledby="site-heading" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="site-heading" className="font-semibold">
            Website
          </h2>
          <InlineForm action={saveSettings} label="Site-Einstellungen" className="mt-4 space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="setting-appstore">App-Store-Link</Label>
              <Input
                id="setting-appstore"
                name="appStoreUrl"
                type="url"
                defaultValue={settings.appStoreUrl ?? ""}
                placeholder="https://apps.apple.com/ch/app/…"
                aria-describedby="setting-appstore-help"
                className="h-9"
              />
              <p id="setting-appstore-help" className="text-xs text-muted-foreground">
                Solange das Feld leer ist, zeigt die Landing Page das Wartelisten-Formular.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setting-email">Kontakt-E-Mail</Label>
              <Input
                id="setting-email"
                name="contactEmail"
                type="email"
                defaultValue={settings.contactEmail ?? ""}
                aria-describedby="setting-email-help"
                className="h-9"
              />
              <p id="setting-email-help" className="text-xs text-muted-foreground">
                Erscheint im Impressum und in der Datenschutzerklärung.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setting-operator">Name der Betreiberin oder des Betreibers</Label>
              <Input
                id="setting-operator"
                name="operatorName"
                defaultValue={settings.operatorName ?? ""}
                maxLength={200}
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setting-address">Postadresse</Label>
              <Textarea
                id="setting-address"
                name="operatorAddress"
                defaultValue={settings.operatorAddress ?? ""}
                rows={3}
                maxLength={500}
                aria-describedby="setting-address-help"
              />
              <p id="setting-address-help" className="text-xs text-muted-foreground">
                Eine Zeile pro Adresszeile. Für ein vollständiges Impressum in der Schweiz sind Name
                und Adresse nötig.
              </p>
            </div>
            <Button type="submit" size="lg">
              Einstellungen speichern
            </Button>
          </InlineForm>
        </section>

        <section aria-labelledby="password-heading" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="password-heading" className="font-semibold">
            Passwort ändern
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Angemeldet als {admin.email}.</p>
          <InlineForm action={changePassword} label="Passwort ändern" className="mt-4 space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="password-current">Aktuelles Passwort</Label>
              <Input
                id="password-current"
                name="current"
                type="password"
                autoComplete="current-password"
                required
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password-next">Neues Passwort</Label>
              <Input
                id="password-next"
                name="next"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                aria-describedby="password-next-help"
                className="h-9"
              />
              <p id="password-next-help" className="text-xs text-muted-foreground">
                Mindestens {MIN_PASSWORD_LENGTH} Zeichen.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password-repeat">Neues Passwort wiederholen</Label>
              <Input
                id="password-repeat"
                name="repeat"
                type="password"
                autoComplete="new-password"
                required
                className="h-9"
              />
            </div>
            <Button type="submit" size="lg">
              Passwort ändern
            </Button>
          </InlineForm>
        </section>
      </div>
    </>
  );
}
