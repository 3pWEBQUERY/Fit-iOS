import type { Prisma } from "@/generated/prisma/client";
import { Badge } from "@/components/ui/badge";
import {
  DateTimeCell,
  UserCell,
  YesNo,
  contains,
  dayRangeFilters,
  typed,
} from "@/lib/admin/resources/cells";
import type { ResourceDef } from "@/lib/admin/resources/types";
import { shortId } from "@/lib/labels";
import { isUuid } from "@/lib/uuid";

type UserRow = Prisma.UserGetPayload<{
  include: {
    sessions: { select: { lastUsedAt: true } };
    _count: { select: { foodEntries: true; workouts: true } };
  };
}>;

export const users: ResourceDef = {
  slug: "users",
  model: "user",
  singular: "Konto",
  plural: "Nutzer",
  description: "Alle Konten der App. In den Details lassen sich Konten sperren, exportieren und löschen.",
  group: "Konten",
  scope: "none",
  softDelete: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  hasCustomPage: true,
  title: (row) => typed<UserRow>(row).displayName ?? `Konto ${shortId(row.id)}`,
  list: {
    include: {
      sessions: {
        where: { kind: "DEVICE" },
        select: { lastUsedAt: true },
        orderBy: { lastUsedAt: "desc" },
        take: 1,
      },
      _count: {
        select: {
          foodEntries: { where: { deletedAt: null } },
          workouts: { where: { deletedAt: null } },
        },
      },
    },
    defaultSort: { key: "created", dir: "desc" },
    sorts: {
      created: (dir) => ({ createdAt: dir }),
      name: (dir) => ({ displayName: { sort: dir, nulls: "last" } }),
    },
    search: {
      placeholder: "Anzeigename, E-Mail oder vollständige ID",
      where: (query) =>
        isUuid(query)
          ? { id: query }
          : { OR: [{ displayName: contains(query) }, { email: contains(query) }] },
    },
    filters: [
      {
        name: "state",
        label: "Sperre",
        type: "select",
        options: [
          { value: "active", label: "Nicht gesperrt" },
          { value: "blocked", label: "Gesperrt" },
        ],
        where: (value) =>
          value === "blocked" ? { blockedAt: { not: null } } : value === "active" ? { blockedAt: null } : undefined,
      },
      {
        name: "apple",
        label: "Apple-ID",
        type: "select",
        options: [
          { value: "linked", label: "Verknüpft" },
          { value: "anonymous", label: "Nicht verknüpft" },
        ],
        where: (value) =>
          value === "linked" ? { appleSub: { not: null } } : value === "anonymous" ? { appleSub: null } : undefined,
      },
      ...dayRangeFilters("createdAt"),
    ],
    columns: [
      { key: "name", label: "Konto", sortKey: "name", render: (row) => <UserCell user={{ id: row.id, displayName: typed<UserRow>(row).displayName }} /> },
      { key: "created", label: "Erstellt", sortKey: "created", render: (row) => <DateTimeCell value={typed<UserRow>(row).createdAt} /> },
      { key: "active", label: "Zuletzt aktiv", render: (row) => <DateTimeCell value={typed<UserRow>(row).sessions[0]?.lastUsedAt} /> },
      { key: "entries", label: "Einträge", align: "right", render: (row) => typed<UserRow>(row)._count.foodEntries },
      { key: "workouts", label: "Workouts", align: "right", render: (row) => typed<UserRow>(row)._count.workouts },
      { key: "email", label: "E-Mail", render: (row) => typed<UserRow>(row).email ?? <span className="text-muted-foreground">–</span> },
      { key: "apple", label: "Apple-ID", render: (row) => <YesNo value={typed<UserRow>(row).appleSub !== null} yes="Verknüpft" no="Nein" /> },
      {
        key: "state",
        label: "Sperre",
        render: (row) =>
          typed<UserRow>(row).blockedAt ? <Badge variant="destructive">Gesperrt</Badge> : <Badge variant="secondary">Keine</Badge>,
      },
    ],
    emptyText: "Sobald jemand die App zum ersten Mal öffnet, erscheint das Konto hier.",
  },
};

type WaitlistRow = Prisma.WaitlistSignupGetPayload<object>;

export const waitlist: ResourceDef = {
  slug: "waitlist",
  model: "waitlistSignup",
  singular: "Wartelisten-Eintrag",
  plural: "Warteliste",
  description: "E-Mail-Adressen, die über den Start der App informiert werden möchten.",
  group: "System",
  scope: "none",
  softDelete: false,
  canCreate: false,
  canEdit: false,
  canDelete: true,
  title: (row) => typed<WaitlistRow>(row).email,
  list: {
    defaultSort: { key: "created", dir: "desc" },
    sorts: {
      created: (dir) => ({ createdAt: dir }),
      email: (dir) => ({ email: dir }),
    },
    search: { placeholder: "E-Mail-Adresse", where: (query) => ({ email: contains(query) }) },
    filters: dayRangeFilters("createdAt"),
    columns: [
      { key: "email", label: "E-Mail-Adresse", sortKey: "email", render: (row) => <span className="font-medium">{typed<WaitlistRow>(row).email}</span> },
      { key: "created", label: "Eingetragen", sortKey: "created", render: (row) => <DateTimeCell value={typed<WaitlistRow>(row).createdAt} /> },
      { key: "consent", label: "Einwilligung", render: (row) => <DateTimeCell value={typed<WaitlistRow>(row).consentAt} /> },
      { key: "source", label: "Herkunft", render: (row) => typed<WaitlistRow>(row).source ?? "–" },
    ],
    emptyText: "Noch hat sich niemand auf der Landing Page eingetragen.",
  },
};

type AuditRow = Prisma.AuditLogGetPayload<{
  include: { adminUser: { select: { email: true } } };
}>;

function JsonBlock({ title, value }: { title: string; value: unknown }) {
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-medium">{title}</h3>
      {value === null || value === undefined ? (
        <p className="mt-2 text-sm text-muted-foreground">Keine Daten</p>
      ) : (
        <pre className="mt-2 max-h-96 overflow-auto rounded-xl bg-muted p-3 text-xs leading-relaxed">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}

export const auditLog: ResourceDef = {
  slug: "audit-log",
  model: "auditLog",
  singular: "Audit-Eintrag",
  plural: "Audit-Log",
  description: "Jede Änderung und jeder Zugriff auf Personendaten im Admin, unveränderlich protokolliert.",
  group: "System",
  scope: "none",
  softDelete: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  title: (row) => typed<AuditRow>(row).summary ?? typed<AuditRow>(row).action,
  list: {
    include: { adminUser: { select: { email: true } } },
    defaultSort: { key: "created", dir: "desc" },
    sorts: { created: (dir) => ({ createdAt: dir }) },
    search: {
      placeholder: "Aktion oder Zusammenfassung",
      where: (query) => ({ OR: [{ action: contains(query) }, { summary: contains(query) }] }),
    },
    filters: [
      {
        name: "kind",
        label: "Art",
        type: "select",
        options: [
          { value: "update", label: "Änderungen" },
          { value: "delete", label: "Löschungen" },
          { value: "view", label: "Lesezugriffe" },
          { value: "auth", label: "An- und Abmeldungen" },
        ],
        where: (value) =>
          value === "auth"
            ? { action: { startsWith: "auth." } }
            : value === "view"
              ? { OR: [{ action: { endsWith: ".view" } }, { action: { endsWith: ".export" } }] }
              : value === "delete"
                ? { action: { endsWith: ".delete" } }
                : value === "update"
                  ? {
                      NOT: [
                        { action: { startsWith: "auth." } },
                        { action: { endsWith: ".view" } },
                        { action: { endsWith: ".export" } },
                        { action: { endsWith: ".delete" } },
                      ],
                    }
                  : undefined,
      },
      {
        name: "user",
        label: "Betroffene Person",
        type: "text",
        placeholder: "Vollständige ID",
        where: (value) => (isUuid(value) ? { targetUserId: value } : undefined),
      },
      ...dayRangeFilters("createdAt"),
    ],
    columns: [
      { key: "created", label: "Zeitpunkt", sortKey: "created", render: (row) => <DateTimeCell value={typed<AuditRow>(row).createdAt} /> },
      { key: "admin", label: "Admin", render: (row) => typed<AuditRow>(row).adminUser?.email ?? "Gelöschter Admin" },
      { key: "action", label: "Aktion", render: (row) => <code className="text-xs">{typed<AuditRow>(row).action}</code> },
      { key: "summary", label: "Zusammenfassung", render: (row) => <span className="block max-w-sm whitespace-normal">{typed<AuditRow>(row).summary ?? "–"}</span> },
      {
        key: "target",
        label: "Betroffene Person",
        render: (row) => {
          const id = typed<AuditRow>(row).targetUserId;
          return id ? <UserCell user={{ id, displayName: "Konto" }} /> : <span className="text-muted-foreground">–</span>;
        },
      },
    ],
    emptyText: "Noch keine Einträge.",
  },
  detailInclude: { adminUser: { select: { email: true } } },
  detail: (row) => {
    const entry = typed<AuditRow>(row);
    return (
      <section className="space-y-5 rounded-2xl border border-border bg-card p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Zeitpunkt</dt>
            <dd><DateTimeCell value={entry.createdAt} /></dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Admin</dt>
            <dd>{entry.adminUser?.email ?? "Gelöschter Admin"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Aktion</dt>
            <dd><code className="text-sm">{entry.action}</code></dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Objekt</dt>
            <dd className="font-mono text-sm">{entry.entityType}{entry.entityId ? ` · ${entry.entityId}` : ""}</dd>
          </div>
        </dl>
        <div className="grid gap-5 lg:grid-cols-2">
          <JsonBlock title="Vorher" value={entry.before} />
          <JsonBlock title="Nachher" value={entry.after} />
        </div>
      </section>
    );
  },
};
