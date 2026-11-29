import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EnvironmentBadge } from "@/components/admin/environment-badge";
import { Logo } from "@/components/site/logo";
import { getAdmin } from "@/lib/auth/admin";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Admin-Anmeldung",
  robots: { index: false, follow: false },
};

/** Wer bereits angemeldet ist, landet direkt im Admin. */
async function RedirectIfSignedIn() {
  if (await getAdmin()) redirect("/admin");
  return null;
}

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-8">
        <div className="flex items-center justify-between gap-3">
          <Logo />
          <EnvironmentBadge />
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">Admin-Anmeldung</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">
          Zugang nur für die Betreiberin. Anmeldungen und Änderungen werden protokolliert.
        </p>
        <LoginForm />
      </div>
    </main>
  );
}
