import type { ReactNode } from "react";
import type { MediaAccess } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";

export type FieldOption = { value: string; label: string };

type FieldBase = {
  name: string;
  label: string;
  required?: boolean;
  help?: string;
  /** Feld belegt die ganze Formularbreite. */
  wide?: boolean;
};

/** Formularfelder. Bewusst nur serialisierbare Werte: gehen an den Client. */
export type FieldDef =
  | (FieldBase & { type: "text"; maxLength?: number; placeholder?: string; pattern?: string })
  | (FieldBase & { type: "textarea" | "markdown"; maxLength?: number; rows?: number })
  | (FieldBase & {
      type: "number";
      min?: number;
      max?: number;
      step?: number;
      integer?: boolean;
      unit?: string;
    })
  | (FieldBase & { type: "date" | "datetime" })
  | (FieldBase & { type: "select"; options: FieldOption[] })
  | (FieldBase & { type: "multiselect"; options: FieldOption[] })
  | (FieldBase & { type: "boolean" })
  | (FieldBase & { type: "lines"; maxItems?: number })
  | (FieldBase & { type: "image" })
  | (FieldBase & { type: "food" });

export type FormValue = string | boolean | string[] | null;
export type FormValues = Record<string, FormValue>;
/** Nach der Validierung: Zahlen sind Zahlen, leere Felder `null`. */
export type ParsedValue = string | number | boolean | string[] | Date | null;
export type ParsedValues = Record<string, ParsedValue>;

export type Row = Record<string, unknown> & { id: string };

export type ColumnDef = {
  key: string;
  label: string;
  /** Schlüssel in `list.sorts`; fehlt er, ist die Spalte nicht sortierbar. */
  sortKey?: string;
  align?: "left" | "right";
  render: (row: Row) => ReactNode;
};

export type FilterDef = {
  name: string;
  label: string;
  type: "select" | "date" | "text";
  options?: FieldOption[];
  placeholder?: string;
  /** Übersetzt den Filterwert in eine Prisma-Bedingung. */
  where: (value: string) => Record<string, unknown> | undefined;
};

export type RowActionDef = {
  key: string;
  label: string;
  variant?: "default" | "destructive";
  /** Rückfrage vor dem Ausführen. */
  confirm?: { title: string; description: string; confirmLabel: string };
  visible?: (row: Row) => boolean;
  run: (tx: Tx, row: Row, context: { adminUserId: string; now: Date }) => Promise<void>;
  /** Text für das Audit-Log. */
  summary: (row: Row) => string;
};

export type ResourceGroup = "Ernährung" | "Training" | "Community" | "Konten" | "System";

export type ResourceDef = {
  slug: string;
  /** Prisma-Delegate, z. B. `foodEntry`. */
  model: string;
  singular: string;
  plural: string;
  description: string;
  group: ResourceGroup;
  /**
   * Wem die Zeilen gehören: bestimmt die Sync-Sperre und den Audit-Bezug.
   * `user` – Spalte `userId`; `mixed` – `userId` oder global; `global` –
   * Bibliotheksinhalte; `none` – nicht synchronisiert.
   */
  scope: "user" | "mixed" | "global" | "none";
  softDelete: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  /** Titel einer Zeile für Überschriften, Rückfragen und das Audit-Log. */
  title: (row: Row) => string;
  /** Zusätzliche Bedingung für alle Abfragen dieser Ressource. */
  baseWhere?: Record<string, unknown>;
  list: {
    include?: Record<string, unknown>;
    defaultSort: { key: string; dir: "asc" | "desc" };
    sorts: Record<string, (dir: "asc" | "desc") => Record<string, unknown> | Record<string, unknown>[]>;
    search?: { placeholder: string; where: (query: string) => Record<string, unknown> };
    filters: FilterDef[];
    columns: ColumnDef[];
    emptyText: string;
  };
  form?: {
    fields: FieldDef[];
    include?: Record<string, unknown>;
    /** Sichtbarkeit von Bildern globaler Zeilen (Zeilen einer Person: immer PRIVATE). */
    imageAccess?: MediaAccess;
    /** Anzeigetexte für Verknüpfungsfelder (Feldname → Text). */
    relationLabels?: (row: Row) => Record<string, string>;
    toValues: (row: Row) => FormValues;
    createValues?: () => FormValues;
    /** Übersetzt validierte Werte in Prisma-Daten. Darf fachliche Fehler werfen. */
    toData: (
      values: ParsedValues,
      context: { tx: Tx; existing: Row | null },
    ) => Promise<Record<string, unknown>> | Record<string, unknown>;
  };
  /** Die Detailseite ist eine eigene Route (z. B. /admin/users/[id]). */
  hasCustomPage?: boolean;
  /** Zusätzliche Bereiche auf der Bearbeiten-Seite (z. B. Zutaten, Sätze). */
  detail?: (row: Row) => ReactNode;
  detailInclude?: Record<string, unknown>;
  rowActions?: RowActionDef[];
  /** Weitergabe eines Soft Delete an abhängige Zeilen. */
  softDeleteCascade?: (tx: Tx, row: Row, now: Date) => Promise<void>;
  /** Personenbezogene Zeilen: Öffnen der Bearbeiten-Seite wird protokolliert. */
  auditViews?: boolean;
};

/** Fachlicher Fehler in `toData`, der einem Feld zugeordnet wird. */
export class FieldError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
    this.name = "FieldError";
  }
}
