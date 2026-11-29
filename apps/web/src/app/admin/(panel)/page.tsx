import type { Metadata } from "next";
import Link from "next/link";
import { DayChart, type DayPoint } from "@/components/admin/day-chart";
import { PageHeader } from "@/components/admin/page-header";
import { requireAdmin } from "@/lib/auth/admin";
import { db } from "@/lib/db";
import { addDays, formatDay, parseDay, todayInZurich } from "@/lib/dates";
import { MEAL_LABELS, formatInteger, formatNumber } from "@/lib/labels";

export const metadata: Metadata = { title: "Dashboard" };

const CHART_DAYS = 14;

function StatTile({
  label,
  value,
  detail,
  href,
}: {
  label: string;
  value: number;
  detail: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="block rounded-2xl border border-border bg-card p-5 transition-colors hover:border-ring/60"
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{formatInteger(value)}</p>
      <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
    </Link>
  );
}

export default async function DashboardPage() {
  await requireAdmin();

  const now = new Date();
  const today = todayInZurich(now);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const chartStart = formatDay(addDays(parseDay(today), -(CHART_DAYS - 1)));

  const [
    usersTotal,
    usersNew,
    activeUsers,
    entriesToday,
    entriesWeek,
    uploadsTotal,
    uploadsWeek,
    openReports,
    waitlist,
    perDay,
    latest,
  ] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: weekAgo } } }),
    db.session
      .findMany({
        where: { kind: "DEVICE", lastUsedAt: { gte: weekAgo }, userId: { not: null } },
        distinct: ["userId"],
        select: { userId: true },
      })
      .then((rows) => rows.length),
    db.$queryRaw<{ count: number }[]>`
      SELECT COUNT(*)::int AS count FROM "FoodEntry"
      WHERE "deletedAt" IS NULL
        AND ("createdAt" AT TIME ZONE 'Europe/Zurich')::date = ${today}::date
    `.then((rows) => rows[0]?.count ?? 0),
    db.foodEntry.count({ where: { deletedAt: null, createdAt: { gte: weekAgo } } }),
    db.media.count({ where: { status: "READY", deletedAt: null } }),
    db.media.count({ where: { status: "READY", deletedAt: null, createdAt: { gte: weekAgo } } }),
    db.report.count({ where: { status: "OPEN" } }),
    db.waitlistSignup.count(),
    db.$queryRaw<{ day: Date; count: number }[]>`
      SELECT ("createdAt" AT TIME ZONE 'Europe/Zurich')::date AS day, COUNT(*)::int AS count
      FROM "FoodEntry"
      WHERE "deletedAt" IS NULL
        AND ("createdAt" AT TIME ZONE 'Europe/Zurich')::date >= ${chartStart}::date
      GROUP BY 1
    `,
    db.foodEntry.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 6,
      include: { user: { select: { id: true, displayName: true } } },
    }),
  ]);

  const counts = new Map(perDay.map((row) => [formatDay(row.day), row.count]));
  const points: DayPoint[] = Array.from({ length: CHART_DAYS }, (_, index) => {
    const day = formatDay(addDays(parseDay(chartStart), index));
    return { day, value: counts.get(day) ?? 0 };
  });

  return (
    <>
      <PageHeader title="Dashboard" description="Was in der App gerade passiert." />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Nutzer"
          value={usersTotal}
          detail={`${formatInteger(usersNew)} neu in 7 Tagen`}
          href="/admin/users"
        />
        <StatTile
          label="Aktive Nutzer"
          value={activeUsers}
          detail="mit Sync in den letzten 7 Tagen"
          href="/admin/users"
        />
        <StatTile
          label="Einträge heute"
          value={entriesToday}
          detail={`${formatInteger(entriesWeek)} in 7 Tagen`}
          href={`/admin/food-entries?f_from=${today}`}
        />
        <StatTile
          label="Uploads"
          value={uploadsTotal}
          detail={`${formatInteger(uploadsWeek)} Bilder in 7 Tagen`}
          href="/admin/food-entries?f_image=with"
        />
        <StatTile
          label="Offene Meldungen"
          value={openReports}
          detail={openReports === 0 ? "Nichts zu moderieren" : "Warten auf Prüfung"}
          href="/admin/reports?f_status=OPEN"
        />
        <StatTile
          label="Warteliste"
          value={waitlist}
          detail="E-Mail-Adressen eingetragen"
          href="/admin/waitlist"
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[3fr_2fr]">
        <DayChart title="Foodtracker-Einträge pro Tag" unit="Einträge" points={points} />

        <section aria-labelledby="latest-heading" className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="latest-heading" className="font-semibold">
              Zuletzt erfasst
            </h2>
            <Link href="/admin/food-entries" className="text-sm underline underline-offset-4">
              Alle ansehen
            </Link>
          </div>
          {latest.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">
              Noch keine Einträge. Sobald jemand in der App eine Mahlzeit erfasst, erscheint sie hier.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {latest.map((entry) => (
                <li key={entry.id}>
                  <Link
                    href={`/admin/food-entries/${entry.id}`}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm hover:underline"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{entry.foodName}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {MEAL_LABELS[entry.meal]} · {entry.user.displayName ?? "Ohne Anzeigename"}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {formatNumber(entry.grams)} g · {formatInteger(entry.kcal)} kcal
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
