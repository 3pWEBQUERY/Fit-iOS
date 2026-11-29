import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { ActionButton } from "@/components/admin/confirm-button";
import { InlineForm } from "@/components/admin/inline-form";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { auditView } from "@/lib/admin/audit";
import { blockUser, deleteUser, signOutUserDevices, unblockUser } from "@/lib/admin/user-actions";
import { requireAdmin } from "@/lib/auth/admin";
import { db } from "@/lib/db";
import { displayDateTime } from "@/lib/dates";
import {
  ACTIVITY_LABELS,
  GOAL_LABELS,
  PUSH_SCOPE_LABELS,
  SEX_LABELS,
  STORY_SCOPE_LABELS,
  formatInteger,
  formatNumber,
  shortId,
} from "@/lib/labels";
import { isUuid } from "@/lib/uuid";

export const metadata: Metadata = { title: "Konto" };

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

export default async function UserDetailPage(props: PageProps<"/admin/users/[id]">) {
  const { id } = await props.params;
  if (!isUuid(id)) notFound();
  const { admin } = await requireAdmin();

  const user = await db.user.findUnique({ where: { id } });
  if (!user) notFound();

  await auditView({
    adminUserId: admin.id,
    action: "user.view",
    entityType: "user",
    entityId: id,
    targetUserId: id,
    summary: "Kontodetails angesehen",
  });

  const live = { userId: id, deletedAt: null };
  const [
    foodEntries,
    water,
    weight,
    workouts,
    recipes,
    customFoods,
    posts,
    media,
    sessions,
    lastWeight,
    openReports,
    followers,
    following,
    pushDevices,
    achievements,
    duels,
  ] = await Promise.all([
      db.foodEntry.count({ where: live }),
      db.waterEntry.count({ where: live }),
      db.weightEntry.count({ where: live }),
      db.workout.count({ where: live }),
      db.recipe.count({ where: live }),
      db.food.count({ where: live }),
      db.post.count({ where: live }),
      db.media.count({ where: { userId: id, deletedAt: null, status: "READY" } }),
      db.session.findMany({
        where: { userId: id, kind: "DEVICE" },
        orderBy: { lastUsedAt: "desc" },
        take: 5,
      }),
      db.weightEntry.findFirst({ where: live, orderBy: { date: "desc" } }),
      db.report.count({
        where: {
          status: "OPEN",
          OR: [{ targetUserId: id }, { post: { userId: id } }, { comment: { userId: id } }],
        },
      }),
      db.follow.count({ where: { followingId: id } }),
      db.follow.count({ where: { followerId: id } }),
      db.pushDevice.count({ where: { userId: id } }),
      db.achievement.count({ where: live }),
      db.duel.count({ where: { OR: [{ creatorId: id }, { opponentId: id }] } }),
    ]);

  const name = user.displayName ?? `Konto ${shortId(id)}`;
  const age = user.birthYear ? new Date().getUTCFullYear() - user.birthYear : null;
  const lists = [
    { href: `/admin/food-entries?f_user=${id}`, label: "Foodtracker-Einträge", count: foodEntries },
    { href: `/admin/water?f_user=${id}`, label: "Wasser-Einträge", count: water },
    { href: `/admin/weight?f_user=${id}`, label: "Gewichts-Einträge", count: weight },
    { href: `/admin/workouts?f_user=${id}`, label: "Workouts", count: workouts },
    { href: `/admin/recipes?f_user=${id}`, label: "Rezepte", count: recipes },
    { href: `/admin/foods?f_user=${id}`, label: "Eigene Lebensmittel", count: customFoods },
    { href: `/admin/posts?f_user=${id}`, label: "Beiträge", count: posts },
    { href: `/admin/achievements?f_user=${id}`, label: "Erfolge", count: achievements },
    { href: `/admin/duels?f_user=${id}`, label: "Wettkämpfe", count: duels },
  ];

  return (
    <>
      <PageHeader
        title={name}
        description={`ID ${id}`}
        back={{ href: "/admin/users", label: "Nutzer" }}
        actions={
          <>
            {user.blockedAt ? <Badge variant="destructive">Gesperrt</Badge> : null}
            {openReports > 0 ? <Badge variant="destructive">{openReports} offene Meldung(en)</Badge> : null}
            <Button asChild variant="outline" size="lg">
              <a href={`/admin/users/${id}/export`}>
                <Download aria-hidden="true" />
                Daten exportieren
              </a>
            </Button>
          </>
        }
      />

      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <section aria-labelledby="profile-heading" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="profile-heading" className="font-semibold">
            Profil und Ziele
          </h2>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4">
            <Fact label="Erstellt" value={displayDateTime(user.createdAt)} />
            <Fact label="E-Mail" value={user.email ?? "Keine (anonym oder Apple)"} />
            <Fact label="Apple-ID" value={user.appleSub ? "Verknüpft" : "Nicht verknüpft"} />
            <Fact label="Alter" value={age ? `${age} Jahre` : "Keine Angabe"} />
            <Fact label="Geschlecht" value={user.sex ? SEX_LABELS[user.sex] : "Keine Angabe"} />
            <Fact label="Grösse" value={user.heightCm ? `${formatNumber(user.heightCm)} cm` : "Keine Angabe"} />
            <Fact
              label="Letztes Gewicht"
              value={lastWeight ? `${formatNumber(lastWeight.weightKg)} kg` : "Keine Angabe"}
            />
            <Fact
              label="Aktivität"
              value={user.activityLevel ? ACTIVITY_LABELS[user.activityLevel] : "Keine Angabe"}
            />
            <Fact label="Ziel" value={user.goal ? GOAL_LABELS[user.goal] : "Keine Angabe"} />
            <Fact
              label="Kalorienziel"
              value={user.calorieGoalKcal ? `${formatInteger(user.calorieGoalKcal)} kcal` : "Keine Angabe"}
            />
            <Fact
              label="Makroziele (P / K / F)"
              value={
                user.proteinGoalG !== null || user.carbsGoalG !== null || user.fatGoalG !== null
                  ? `${formatInteger(user.proteinGoalG)} / ${formatInteger(user.carbsGoalG)} / ${formatInteger(user.fatGoalG)} g`
                  : "Keine Angabe"
              }
            />
            <Fact
              label="Wasserziel"
              value={user.waterGoalMl ? `${formatInteger(user.waterGoalMl)} ml` : "Keine Angabe"}
            />
            <Fact
              label="Gewichtsziel"
              value={user.weightGoalKg ? `${formatNumber(user.weightGoalKg)} kg` : "Keine Angabe"}
            />
            <Fact
              label="Einwilligung"
              value={
                user.consentAt
                  ? `${displayDateTime(user.consentAt)} (Fassung ${user.consentVersion ?? "unbekannt"})`
                  : "Noch nicht erteilt"
              }
            />
            <Fact label="Bilder" value={String(media)} />
            <Fact label="Follower" value={formatInteger(followers)} />
            <Fact label="Folgt" value={formatInteger(following)} />
            <Fact label="Storys von" value={STORY_SCOPE_LABELS[user.storyScope]} />
            <Fact label="Push-Mitteilungen" value={PUSH_SCOPE_LABELS[user.pushScope]} />
            <Fact label="Geräte mit Push-Mitteilungen" value={formatInteger(pushDevices)} />
          </dl>
        </section>

        <section aria-labelledby="data-heading" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="data-heading" className="font-semibold">
            Daten dieses Kontos
          </h2>
          <ul className="mt-3 divide-y divide-border">
            {lists.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="flex items-center justify-between py-2.5 text-sm hover:underline"
                >
                  {item.label}
                  <span className="tabular-nums text-muted-foreground">{item.count}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href={`/admin/audit-log?f_user=${id}`}
            className="mt-3 inline-block text-sm underline underline-offset-4"
          >
            Admin-Zugriffe auf dieses Konto ansehen
          </Link>
        </section>

        <section aria-labelledby="devices-heading" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="devices-heading" className="font-semibold">
            Geräte
          </h2>
          {sessions.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Keine angemeldeten Geräte.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {sessions.map((session) => (
                <li key={session.id} className="flex flex-wrap justify-between gap-2">
                  <span className="min-w-0 truncate">{session.userAgent ?? "Unbekanntes Gerät"}</span>
                  <span className="text-muted-foreground">
                    {session.revokedAt ? "Abgemeldet" : `Zuletzt aktiv ${displayDateTime(session.lastUsedAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4">
            <ActionButton
              action={signOutUserDevices.bind(null, id)}
              confirm={{
                title: "Alle Geräte abmelden?",
                description:
                  "Die App legt beim nächsten Start ein neues anonymes Konto an. Ohne «Mit Apple anmelden» kommt die Person nicht mehr an die Daten dieses Kontos.",
                confirmLabel: "Geräte abmelden",
              }}
            >
              Alle Geräte abmelden
            </ActionButton>
          </div>
        </section>

        <section aria-labelledby="moderation-heading" className="rounded-2xl border border-border bg-card p-5">
          <h2 id="moderation-heading" className="font-semibold">
            Sperren
          </h2>
          {user.blockedAt ? (
            <>
              <p className="mt-3 text-sm text-muted-foreground">
                Gesperrt seit {displayDateTime(user.blockedAt)}
                {user.blockedReason ? `. Grund: ${user.blockedReason}` : ""}
              </p>
              <div className="mt-4">
                <ActionButton action={unblockUser.bind(null, id)}>Sperre aufheben</ActionButton>
              </div>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm text-muted-foreground">
                Ein gesperrtes Konto kann nicht mehr synchronisieren und ist in der Community
                unsichtbar. Export und Löschung bleiben der Person in der App möglich.
              </p>
              <InlineForm
                action={blockUser.bind(null, id)}
                label="Konto sperren"
                className="mt-4 flex flex-wrap items-end gap-3"
              >
                <div className="min-w-56 flex-1 space-y-1.5">
                  <Label htmlFor="block-reason">Grund der Sperre</Label>
                  <Input id="block-reason" name="reason" maxLength={300} required className="h-9" />
                </div>
                <Button type="submit" variant="destructive" size="lg">
                  Konto sperren
                </Button>
              </InlineForm>
            </>
          )}
        </section>

        <section
          aria-labelledby="delete-heading"
          className="rounded-2xl border border-destructive/40 bg-card p-5 lg:col-span-2"
        >
          <h2 id="delete-heading" className="font-semibold">
            Konto löschen
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Löscht das Konto mit allen Einträgen, Rezepten, Workouts, Beiträgen und Bildern
            unwiderruflich aus Datenbank und Bildspeicher. Nutze das für Löschbegehren. Exportiere
            vorher die Daten, falls die Person eine Kopie wünscht.
          </p>
          <div className="mt-4">
            <ActionButton
              action={deleteUser.bind(null, id)}
              variant="destructive"
              size="lg"
              redirectTo="/admin/users"
              confirm={{
                title: `«${name}» endgültig löschen?`,
                description: `Es werden ${foodEntries} Foodtracker-Einträge, ${workouts} Workouts und ${media} Bilder gelöscht. Das lässt sich nicht rückgängig machen.`,
                confirmLabel: "Endgültig löschen",
              }}
            >
              Konto und alle Daten löschen
            </ActionButton>
          </div>
        </section>
      </div>
    </>
  );
}
