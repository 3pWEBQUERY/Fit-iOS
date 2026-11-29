import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LogOut } from "lucide-react";
import { EnvironmentBadge } from "@/components/admin/environment-badge";
import { MobileNav, SidebarNav, type NavGroup } from "@/components/admin/nav";
import { Logo } from "@/components/site/logo";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { logoutAction } from "@/lib/admin/auth-actions";
import { RESOURCES } from "@/lib/admin/resources";
import type { ResourceGroup } from "@/lib/admin/resources/types";
import { requireAdmin } from "@/lib/auth/admin";
import { db } from "@/lib/db";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s – Admin" },
  robots: { index: false, follow: false },
};

const GROUP_ORDER: ResourceGroup[] = ["Ernährung", "Training", "Community", "Konten", "System"];

function buildNavigation(openReports: number): NavGroup[] {
  const groups: NavGroup[] = [
    { label: "Überblick", items: [{ href: "/admin", label: "Dashboard" }] },
  ];
  for (const label of GROUP_ORDER) {
    const items = RESOURCES.filter((resource) => resource.group === label).map((resource) => ({
      href: `/admin/${resource.slug}`,
      label: resource.plural,
      badge: resource.slug === "reports" && openReports > 0 ? openReports : undefined,
    }));
    if (label === "System") items.push({ href: "/admin/settings", label: "Einstellungen", badge: undefined });
    groups.push({ label, items });
  }
  return groups;
}

async function Shell({ children }: { children: ReactNode }) {
  const { admin } = await requireAdmin();
  const openReports = await db.report.count({ where: { status: "OPEN" } });
  const navigation = buildNavigation(openReports);

  return (
    <div className="flex min-h-dvh flex-1">
      <aside className="hidden w-60 shrink-0 border-r border-sidebar-border bg-sidebar lg:block">
        <div className="sticky top-0 max-h-dvh overflow-y-auto p-4">
          <Link href="/admin" className="mb-6 block rounded-lg px-3 py-1" aria-label="Zum Dashboard">
            <Logo />
          </Link>
          <SidebarNav groups={navigation} />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <MobileNav groups={navigation} />
            <span className="text-sm font-medium lg:hidden">Admin</span>
            <EnvironmentBadge />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="hidden text-sm text-muted-foreground sm:inline">{admin.email}</span>
            <ThemeToggle />
            <form action={logoutAction}>
              <Button type="submit" variant="ghost" size="lg">
                <LogOut aria-hidden="true" />
                Abmelden
              </Button>
            </form>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
      <Toaster position="bottom-right" richColors />
    </div>
  );
}

function ShellFallback() {
  return (
    <div className="flex min-h-dvh flex-1" aria-busy="true" aria-label="Admin lädt">
      <div className="hidden w-60 border-r border-sidebar-border bg-sidebar p-4 lg:block">
        <Skeleton className="h-7 w-24" />
        <div className="mt-8 space-y-3">
          {Array.from({ length: 10 }, (_, index) => (
            <Skeleton key={index} className="h-6 w-full" />
          ))}
        </div>
      </div>
      <div className="flex-1 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-6 h-80 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
