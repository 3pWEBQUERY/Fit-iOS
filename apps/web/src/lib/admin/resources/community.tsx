import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { Badge } from "@/components/ui/badge";
import {
  Clip,
  DateTimeCell,
  DayCell,
  Thumb,
  UserCell,
  YesNo,
  contains,
  dayRangeFilters,
  typed,
  userCondition,
  userFilter,
} from "@/lib/admin/resources/cells";
import { day, text } from "@/lib/admin/resources/engine";
import { parseDay, todayInZurich } from "@/lib/dates";
import { isUuid } from "@/lib/uuid";
import { FieldError, type FilterDef, type ResourceDef, type RowActionDef } from "@/lib/admin/resources/types";
import {
  CHALLENGE_METRIC_LABELS,
  DUEL_STATUS_LABELS,
  POST_KIND_LABELS,
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_LABELS,
  formatInteger,
  options,
} from "@/lib/labels";

const userSelect = { select: { id: true, displayName: true } } as const;

const visibilityFilter: FilterDef = {
  name: "visibility",
  label: "Sichtbarkeit",
  type: "select",
  options: [
    { value: "visible", label: "Sichtbar" },
    { value: "hidden", label: "Ausgeblendet" },
  ],
  where: (value) =>
    value === "visible" ? { hiddenAt: null } : value === "hidden" ? { hiddenAt: { not: null } } : undefined,
};

type Hideable = { hiddenAt: Date | null };

function hideActions(model: "post" | "comment", noun: string): RowActionDef[] {
  return [
    {
      key: "hide",
      label: "Ausblenden",
      confirm: {
        title: `${noun} ausblenden?`,
        description: `Der ${noun} ist danach für niemanden in der Community sichtbar. Du kannst ihn wieder einblenden.`,
        confirmLabel: "Ausblenden",
      },
      visible: (row) => typed<Hideable>(row).hiddenAt === null,
      run: async (tx, row, { now }) => {
        const data = { hiddenAt: now, hiddenReason: "Von der Moderation ausgeblendet" };
        if (model === "post") await tx.post.update({ where: { id: row.id }, data });
        else await tx.comment.update({ where: { id: row.id }, data });
      },
      summary: () => `${noun} ausgeblendet`,
    },
    {
      key: "unhide",
      label: "Einblenden",
      visible: (row) => typed<Hideable>(row).hiddenAt !== null,
      run: async (tx, row) => {
        const data = { hiddenAt: null, hiddenReason: null };
        if (model === "post") await tx.post.update({ where: { id: row.id }, data });
        else await tx.comment.update({ where: { id: row.id }, data });
      },
      summary: () => `${noun} wieder eingeblendet`,
    },
  ];
}

type PostRow = Prisma.PostGetPayload<{
  include: {
    user: { select: { id: true; displayName: true } };
    _count: { select: { likes: true; comments: true; reports: true } };
  };
}>;

export const posts: ResourceDef = {
  slug: "posts",
  model: "post",
  singular: "Beitrag",
  plural: "Beiträge",
  description: "Beiträge im Community-Feed. Ausgeblendete Beiträge sieht niemand mehr.",
  group: "Community",
  scope: "none",
  softDelete: true,
  canCreate: false,
  canEdit: false,
  canDelete: true,
  title: (row) => {
    const post = typed<PostRow>(row);
    return post.text ? post.text.slice(0, 40) : POST_KIND_LABELS[post.kind];
  },
  rowActions: hideActions("post", "Beitrag"),
  list: {
    include: {
      user: userSelect,
      _count: { select: { likes: true, comments: true, reports: { where: { status: "OPEN" } } } },
    },
    defaultSort: { key: "created", dir: "desc" },
    sorts: { created: (dir) => ({ createdAt: dir }) },
    search: { placeholder: "Text des Beitrags", where: (query) => ({ text: contains(query) }) },
    filters: [
      userFilter,
      visibilityFilter,
      {
        name: "kind",
        label: "Art",
        type: "select",
        options: options(POST_KIND_LABELS),
        where: (value) => (value in POST_KIND_LABELS ? { kind: value } : undefined),
      },
      ...dayRangeFilters("createdAt"),
    ],
    columns: [
      { key: "created", label: "Erstellt", sortKey: "created", render: (row) => <DateTimeCell value={typed<PostRow>(row).createdAt} /> },
      { key: "user", label: "Autorin/Autor", render: (row) => <UserCell user={typed<PostRow>(row).user} /> },
      { key: "kind", label: "Art", render: (row) => POST_KIND_LABELS[typed<PostRow>(row).kind] },
      { key: "text", label: "Text", render: (row) => <Clip text={typed<PostRow>(row).text} max={140} /> },
      { key: "image", label: "Bild", render: (row) => <Thumb mediaId={typed<PostRow>(row).imageId} alt="Bild des Beitrags" /> },
      {
        key: "stats",
        label: "Likes / Kommentare",
        align: "right",
        render: (row) => `${typed<PostRow>(row)._count.likes} / ${typed<PostRow>(row)._count.comments}`,
      },
      {
        key: "reports",
        label: "Offene Meldungen",
        align: "right",
        render: (row) => {
          const count = typed<PostRow>(row)._count.reports;
          return count > 0 ? <Badge variant="destructive">{count}</Badge> : "0";
        },
      },
      { key: "visibility", label: "Sichtbarkeit", render: (row) => <YesNo value={typed<PostRow>(row).hiddenAt === null} yes="Sichtbar" no="Ausgeblendet" /> },
    ],
    emptyText: "Noch hat niemand etwas in der Community geteilt.",
  },
};

type CommentRow = Prisma.CommentGetPayload<{
  include: { user: { select: { id: true; displayName: true } } };
}>;

export const comments: ResourceDef = {
  slug: "comments",
  model: "comment",
  singular: "Kommentar",
  plural: "Kommentare",
  description: "Kommentare zu Beiträgen im Community-Feed.",
  group: "Community",
  scope: "none",
  softDelete: true,
  canCreate: false,
  canEdit: false,
  canDelete: true,
  title: (row) => typed<CommentRow>(row).text.slice(0, 40),
  rowActions: hideActions("comment", "Kommentar"),
  list: {
    include: { user: userSelect },
    defaultSort: { key: "created", dir: "desc" },
    sorts: { created: (dir) => ({ createdAt: dir }) },
    search: { placeholder: "Text des Kommentars", where: (query) => ({ text: contains(query) }) },
    filters: [userFilter, visibilityFilter, ...dayRangeFilters("createdAt")],
    columns: [
      { key: "created", label: "Erstellt", sortKey: "created", render: (row) => <DateTimeCell value={typed<CommentRow>(row).createdAt} /> },
      { key: "user", label: "Autorin/Autor", render: (row) => <UserCell user={typed<CommentRow>(row).user} /> },
      { key: "text", label: "Text", render: (row) => <Clip text={typed<CommentRow>(row).text} max={200} /> },
      { key: "visibility", label: "Sichtbarkeit", render: (row) => <YesNo value={typed<CommentRow>(row).hiddenAt === null} yes="Sichtbar" no="Ausgeblendet" /> },
    ],
    emptyText: "Noch hat niemand einen Beitrag kommentiert.",
  },
};

type ReportRow = Prisma.ReportGetPayload<{
  include: {
    reporter: { select: { id: true; displayName: true } };
    post: { select: { id: true; text: true; userId: true; hiddenAt: true } };
    comment: { select: { id: true; text: true; userId: true; hiddenAt: true } };
    targetUser: { select: { id: true; displayName: true; blockedAt: true } };
  };
}>;

const reportInclude = {
  reporter: userSelect,
  post: { select: { id: true, text: true, userId: true, hiddenAt: true } },
  comment: { select: { id: true, text: true, userId: true, hiddenAt: true } },
  targetUser: { select: { id: true, displayName: true, blockedAt: true } },
};

/** Konto, gegen das sich eine Meldung richtet (direkt oder als Autorin/Autor). */
function reportedUserId(report: ReportRow): string | null {
  return report.targetUser?.id ?? report.post?.userId ?? report.comment?.userId ?? null;
}

const isOpen = (row: Record<string, unknown>) => row.status === "OPEN";

export const reports: ResourceDef = {
  slug: "reports",
  model: "report",
  singular: "Meldung",
  plural: "Meldungen",
  description: "Gemeldete Beiträge, Kommentare und Konten. Offene Meldungen zuerst bearbeiten.",
  group: "Community",
  scope: "none",
  softDelete: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  title: (row) => `${REPORT_REASON_LABELS[typed<ReportRow>(row).reason]} (${REPORT_TARGET_LABELS[typed<ReportRow>(row).targetType]})`,
  rowActions: [
    {
      key: "hide-content",
      label: "Inhalt ausblenden",
      confirm: {
        title: "Gemeldeten Inhalt ausblenden?",
        description:
          "Der Beitrag oder Kommentar wird für alle ausgeblendet und die Meldung als erledigt markiert.",
        confirmLabel: "Ausblenden und erledigen",
      },
      visible: (row) => isOpen(row) && typed<ReportRow>(row).targetType !== "USER",
      run: async (tx, row, { adminUserId, now }) => {
        const report = await tx.report.findUniqueOrThrow({ where: { id: row.id } });
        const data = { hiddenAt: now, hiddenReason: "Nach Meldung ausgeblendet" };
        if (report.postId) await tx.post.update({ where: { id: report.postId }, data });
        if (report.commentId) await tx.comment.update({ where: { id: report.commentId }, data });
        // Alle offenen Meldungen zum selben Inhalt sind damit erledigt.
        await tx.report.updateMany({
          where: {
            status: "OPEN",
            OR: [
              ...(report.postId ? [{ postId: report.postId }] : []),
              ...(report.commentId ? [{ commentId: report.commentId }] : []),
            ],
          },
          data: {
            status: "RESOLVED",
            resolvedAt: now,
            resolvedByAdmin: adminUserId,
            resolutionNote: "Inhalt ausgeblendet",
          },
        });
      },
      summary: () => "Gemeldeten Inhalt ausgeblendet und Meldung erledigt",
    },
    {
      key: "block-user",
      label: "Konto sperren",
      variant: "destructive",
      confirm: {
        title: "Gemeldetes Konto sperren?",
        description:
          "Das Konto kann die App nicht mehr mit dem Server abgleichen und verschwindet aus der Community. Export und Löschung bleiben der Person möglich. Die Sperre lässt sich in den Nutzerdetails aufheben.",
        confirmLabel: "Sperren und erledigen",
      },
      visible: (row) => isOpen(row),
      run: async (tx, row, { adminUserId, now }) => {
        const report = await tx.report.findUniqueOrThrow({
          where: { id: row.id },
          include: { post: { select: { userId: true } }, comment: { select: { userId: true } } },
        });
        const userId = report.targetUserId ?? report.post?.userId ?? report.comment?.userId;
        if (userId) {
          await tx.user.update({
            where: { id: userId },
            data: { blockedAt: now, blockedReason: "Nach Meldung gesperrt" },
          });
        }
        await tx.report.update({
          where: { id: row.id },
          data: {
            status: "RESOLVED",
            resolvedAt: now,
            resolvedByAdmin: adminUserId,
            resolutionNote: "Konto gesperrt",
          },
        });
      },
      summary: () => "Gemeldetes Konto gesperrt und Meldung erledigt",
    },
    {
      key: "dismiss",
      label: "Abweisen",
      visible: (row) => isOpen(row),
      run: async (tx, row, { adminUserId, now }) => {
        await tx.report.update({
          where: { id: row.id },
          data: {
            status: "DISMISSED",
            resolvedAt: now,
            resolvedByAdmin: adminUserId,
            resolutionNote: "Kein Verstoss",
          },
        });
      },
      summary: () => "Meldung abgewiesen",
    },
    {
      key: "reopen",
      label: "Wieder öffnen",
      visible: (row) => !isOpen(row),
      run: async (tx, row) => {
        await tx.report.update({
          where: { id: row.id },
          data: { status: "OPEN", resolvedAt: null, resolvedByAdmin: null, resolutionNote: null },
        });
      },
      summary: () => "Meldung wieder geöffnet",
    },
  ],
  list: {
    include: reportInclude,
    defaultSort: { key: "created", dir: "desc" },
    sorts: {
      created: (dir) => ({ createdAt: dir }),
      status: (dir) => [{ status: dir }, { createdAt: "desc" }],
    },
    search: { placeholder: "Details der Meldung", where: (query) => ({ details: contains(query) }) },
    filters: [
      {
        name: "status",
        label: "Bearbeitung",
        type: "select",
        options: options(REPORT_STATUS_LABELS),
        where: (value) => (value in REPORT_STATUS_LABELS ? { status: value } : undefined),
      },
      {
        name: "reason",
        label: "Grund",
        type: "select",
        options: options(REPORT_REASON_LABELS),
        where: (value) => (value in REPORT_REASON_LABELS ? { reason: value } : undefined),
      },
      {
        name: "target",
        label: "Ziel",
        type: "select",
        options: options(REPORT_TARGET_LABELS),
        where: (value) => (value in REPORT_TARGET_LABELS ? { targetType: value } : undefined),
      },
      {
        name: "reporter",
        label: "Gemeldet von",
        type: "text",
        placeholder: "ID oder Anzeigename",
        where: (value) => userCondition(value, "reporter", "reporterId"),
      },
    ],
    columns: [
      { key: "created", label: "Gemeldet", sortKey: "created", render: (row) => <DateTimeCell value={typed<ReportRow>(row).createdAt} /> },
      { key: "reason", label: "Grund", render: (row) => REPORT_REASON_LABELS[typed<ReportRow>(row).reason] },
      {
        key: "target",
        label: "Gemeldeter Inhalt",
        render: (row) => {
          const report = typed<ReportRow>(row);
          const accountId = reportedUserId(report);
          const content = report.post?.text ?? report.comment?.text ?? null;
          const hidden = report.post?.hiddenAt ?? report.comment?.hiddenAt ?? null;
          return (
            <div className="min-w-52 space-y-1">
              <Badge variant="secondary">{REPORT_TARGET_LABELS[report.targetType]}</Badge>
              {report.targetType === "USER" ? null : <Clip text={content ?? "Ohne Text (nur Bild)"} max={160} />}
              {hidden ? <span className="block text-xs text-muted-foreground">Bereits ausgeblendet</span> : null}
              {accountId ? (
                <Link href={`/admin/users/${accountId}`} className="block text-xs underline underline-offset-2">
                  Konto ansehen
                  {report.targetUser?.blockedAt ? " (gesperrt)" : ""}
                </Link>
              ) : null}
            </div>
          );
        },
      },
      { key: "details", label: "Begründung", render: (row) => <Clip text={typed<ReportRow>(row).details} max={160} /> },
      { key: "reporter", label: "Gemeldet von", render: (row) => <UserCell user={typed<ReportRow>(row).reporter} /> },
      {
        key: "status",
        label: "Bearbeitung",
        sortKey: "status",
        render: (row) => {
          const report = typed<ReportRow>(row);
          return (
            <div>
              <Badge variant={report.status === "OPEN" ? "destructive" : "secondary"}>
                {REPORT_STATUS_LABELS[report.status]}
              </Badge>
              {report.resolutionNote ? (
                <span className="mt-1 block text-xs text-muted-foreground">{report.resolutionNote}</span>
              ) : null}
            </div>
          );
        },
      },
    ],
    emptyText: "Es wurde noch nichts gemeldet.",
  },
};

type ChallengeRow = Prisma.ChallengeGetPayload<{
  include: { _count: { select: { participations: true } } };
}>;

export const challenges: ResourceDef = {
  slug: "challenges",
  model: "challenge",
  singular: "Challenge",
  plural: "Challenges",
  description:
    "Gemeinsame Ziele für die Community. Der Fortschritt wird aus den synchronisierten Einträgen berechnet.",
  group: "Community",
  scope: "none",
  softDelete: true,
  canCreate: true,
  canEdit: true,
  canDelete: true,
  title: (row) => typed<ChallengeRow>(row).title,
  list: {
    include: { _count: { select: { participations: true } } },
    defaultSort: { key: "start", dir: "desc" },
    sorts: {
      start: (dir) => ({ startDate: dir }),
      title: (dir) => ({ title: dir }),
    },
    search: {
      placeholder: "Titel oder Beschreibung",
      where: (query) => ({ OR: [{ title: contains(query) }, { description: contains(query) }] }),
    },
    filters: [
      {
        name: "metric",
        label: "Messgrösse",
        type: "select",
        options: options(CHALLENGE_METRIC_LABELS),
        where: (value) => (value in CHALLENGE_METRIC_LABELS ? { metric: value } : undefined),
      },
    ],
    columns: [
      { key: "title", label: "Titel", sortKey: "title", render: (row) => <span className="font-medium">{typed<ChallengeRow>(row).title}</span> },
      { key: "metric", label: "Messgrösse", render: (row) => CHALLENGE_METRIC_LABELS[typed<ChallengeRow>(row).metric] },
      { key: "target", label: "Ziel", align: "right", render: (row) => formatInteger(typed<ChallengeRow>(row).target) },
      {
        key: "start",
        label: "Zeitraum",
        sortKey: "start",
        render: (row) => (
          <span className="whitespace-nowrap">
            <DayCell value={typed<ChallengeRow>(row).startDate} /> bis <DayCell value={typed<ChallengeRow>(row).endDate} />
          </span>
        ),
      },
      { key: "participants", label: "Teilnehmende", align: "right", render: (row) => typed<ChallengeRow>(row)._count.participations },
      { key: "published", label: "Sichtbarkeit", render: (row) => <YesNo value={typed<ChallengeRow>(row).isPublished} yes="Veröffentlicht" no="Entwurf" /> },
    ],
    emptyText: "Noch keine Challenge. Lege die erste an.",
  },
  form: {
    imageAccess: "AUTHENTICATED",
    fields: [
      { type: "text", name: "title", label: "Titel", required: true, maxLength: 120, wide: true },
      { type: "textarea", name: "description", label: "Beschreibung", required: true, maxLength: 1000, rows: 3 },
      { type: "select", name: "metric", label: "Messgrösse", required: true, options: options(CHALLENGE_METRIC_LABELS) },
      { type: "number", name: "target", label: "Zielwert", required: true, integer: true, min: 1, max: 10000000, help: "In der Einheit der Messgrösse, z. B. 7 Tage oder 10000 kg." },
      { type: "date", name: "startDate", label: "Beginn", required: true },
      { type: "date", name: "endDate", label: "Ende", required: true },
      { type: "boolean", name: "isPublished", label: "In der App veröffentlicht" },
      { type: "image", name: "imageId", label: "Bild" },
    ],
    createValues: () => ({ isPublished: false }),
    toValues: (row) => {
      const challenge = typed<ChallengeRow>(row);
      return {
        title: challenge.title,
        description: challenge.description,
        metric: challenge.metric,
        target: text(challenge.target),
        startDate: day(challenge.startDate),
        endDate: day(challenge.endDate),
        isPublished: challenge.isPublished,
        imageId: text(challenge.imageId),
      };
    },
    toData: (values) => {
      if ((values.endDate as Date) < (values.startDate as Date)) {
        throw new FieldError("endDate", "Das Ende liegt vor dem Beginn.");
      }
      return { ...values, imageId: (values.imageId as string | null) ?? null };
    },
  },
};

type AchievementRow = Prisma.AchievementGetPayload<{
  include: { user: { select: { id: true; displayName: true } } };
}>;

export const achievements: ResourceDef = {
  slug: "achievements",
  model: "achievement",
  singular: "Erfolg",
  plural: "Erfolge",
  description:
    "Freigeschaltete Erfolge der Nutzerinnen und Nutzer. Ein gelöschter Erfolg verschwindet beim nächsten Sync aus der App.",
  group: "Community",
  scope: "user",
  softDelete: true,
  canCreate: false,
  canEdit: false,
  canDelete: true,
  title: (row) => typed<AchievementRow>(row).key,
  list: {
    include: { user: userSelect },
    defaultSort: { key: "unlocked", dir: "desc" },
    sorts: {
      unlocked: (dir) => ({ unlockedAt: dir }),
      key: (dir) => [{ key: dir }, { unlockedAt: "desc" }],
    },
    search: { placeholder: "Schlüssel des Erfolgs", where: (query) => ({ key: contains(query) }) },
    filters: [userFilter, ...dayRangeFilters("unlockedAt")],
    columns: [
      { key: "unlocked", label: "Freigeschaltet", sortKey: "unlocked", render: (row) => <DateTimeCell value={typed<AchievementRow>(row).unlockedAt} /> },
      { key: "user", label: "Nutzer", render: (row) => <UserCell user={typed<AchievementRow>(row).user} /> },
      { key: "key", label: "Schlüssel", sortKey: "key", render: (row) => <span className="font-mono text-sm">{typed<AchievementRow>(row).key}</span> },
    ],
    emptyText: "Erfolge entstehen in der App und erscheinen hier nach dem nächsten Sync.",
  },
};

type DuelRow = Prisma.DuelGetPayload<{
  include: {
    creator: { select: { id: true; displayName: true } };
    opponent: { select: { id: true; displayName: true } };
  };
}>;

const duelName = (user: { displayName: string | null }) => user.displayName ?? "Ohne Anzeigename";

export const duels: ResourceDef = {
  slug: "duels",
  model: "duel",
  singular: "Wettkampf",
  plural: "Wettkämpfe",
  description:
    "Wettkämpfe zwischen zwei Konten. Der Stand wird aus den synchronisierten Einträgen im Zeitraum berechnet.",
  group: "Community",
  scope: "none",
  softDelete: false,
  canCreate: false,
  canEdit: false,
  canDelete: true,
  title: (row) => `${duelName(typed<DuelRow>(row).creator)} gegen ${duelName(typed<DuelRow>(row).opponent)}`,
  list: {
    include: { creator: userSelect, opponent: userSelect },
    defaultSort: { key: "created", dir: "desc" },
    sorts: {
      created: (dir) => ({ createdAt: dir }),
      start: (dir) => ({ startDate: dir }),
    },
    filters: [
      {
        name: "user",
        label: "Teilnehmende",
        type: "text",
        placeholder: "ID oder Anzeigename",
        where: (value) =>
          isUuid(value)
            ? { OR: [{ creatorId: value }, { opponentId: value }] }
            : {
                OR: [
                  { creator: { displayName: contains(value) } },
                  { opponent: { displayName: contains(value) } },
                ],
              },
      },
      {
        name: "status",
        label: "Status",
        type: "select",
        options: options(DUEL_STATUS_LABELS),
        where: (value) => (value in DUEL_STATUS_LABELS ? { status: value } : undefined),
      },
      {
        name: "metric",
        label: "Messgrösse",
        type: "select",
        options: options(CHALLENGE_METRIC_LABELS),
        where: (value) => (value in CHALLENGE_METRIC_LABELS ? { metric: value } : undefined),
      },
    ],
    columns: [
      { key: "created", label: "Erstellt", sortKey: "created", render: (row) => <DateTimeCell value={typed<DuelRow>(row).createdAt} /> },
      { key: "creator", label: "Herausgefordert von", render: (row) => <UserCell user={typed<DuelRow>(row).creator} /> },
      { key: "opponent", label: "Gegen", render: (row) => <UserCell user={typed<DuelRow>(row).opponent} /> },
      { key: "metric", label: "Messgrösse", render: (row) => CHALLENGE_METRIC_LABELS[typed<DuelRow>(row).metric] },
      {
        key: "start",
        label: "Zeitraum",
        sortKey: "start",
        render: (row) => (
          <span className="whitespace-nowrap">
            <DayCell value={typed<DuelRow>(row).startDate} /> bis <DayCell value={typed<DuelRow>(row).endDate} />
          </span>
        ),
      },
      {
        key: "status",
        label: "Status",
        render: (row) => {
          const duel = typed<DuelRow>(row);
          // «Beendet» ist kein gespeicherter Status, sondern ergibt sich aus dem Enddatum.
          const finished = duel.status === "ACTIVE" && duel.endDate < parseDay(todayInZurich());
          return (
            <Badge variant={duel.status === "ACTIVE" && !finished ? "default" : "secondary"}>
              {finished ? "Beendet" : duel.status === "ACTIVE" ? "Läuft" : DUEL_STATUS_LABELS[duel.status]}
            </Badge>
          );
        },
      },
    ],
    emptyText: "Noch hat niemand jemanden zu einem Wettkampf herausgefordert.",
  },
};
