import type { Prisma } from "@/generated/prisma/client";
import { RecipeIngredients } from "@/components/admin/recipe-ingredients";
import { WorkoutSets } from "@/components/admin/workout-sets";
import {
  Clip,
  DateTimeCell,
  DayCell,
  UserCell,
  YesNo,
  contains,
  dayRangeFilters,
  typed,
  userFilter,
} from "@/lib/admin/resources/cells";
import { dateTimeLocal, day, text } from "@/lib/admin/resources/engine";
import { FieldError, type ResourceDef } from "@/lib/admin/resources/types";
import { formatInteger, formatNumber } from "@/lib/labels";
import { softDeleteRecipe, softDeleteWorkout } from "@/lib/sync/soft-delete";

const userSelect = { user: { select: { id: true, displayName: true } } };

type RecipeRow = Prisma.RecipeGetPayload<{
  include: {
    user: { select: { id: true; displayName: true } };
    _count: { select: { ingredients: true } };
  };
}>;

export const recipes: ResourceDef = {
  slug: "recipes",
  model: "recipe",
  singular: "Rezept",
  plural: "Rezepte",
  description: "Eigene Rezepte der Nutzerinnen und Nutzer mit ihren Zutaten.",
  group: "Ernährung",
  scope: "user",
  softDelete: true,
  canCreate: false,
  canEdit: true,
  canDelete: true,
  auditViews: true,
  title: (row) => typed<RecipeRow>(row).name,
  softDeleteCascade: (tx, row, now) => softDeleteRecipe(tx, row.id, now),
  list: {
    include: { ...userSelect, _count: { select: { ingredients: { where: { deletedAt: null } } } } },
    defaultSort: { key: "updated", dir: "desc" },
    sorts: {
      name: (dir) => ({ name: dir }),
      updated: (dir) => ({ updatedAt: dir }),
    },
    search: { placeholder: "Name des Rezepts", where: (query) => ({ name: contains(query) }) },
    filters: [userFilter],
    columns: [
      { key: "name", label: "Name", sortKey: "name", render: (row) => <span className="font-medium">{typed<RecipeRow>(row).name}</span> },
      { key: "user", label: "Nutzer", render: (row) => <UserCell user={typed<RecipeRow>(row).user} /> },
      { key: "servings", label: "Portionen", align: "right", render: (row) => formatNumber(typed<RecipeRow>(row).servings) },
      { key: "ingredients", label: "Zutaten", align: "right", render: (row) => typed<RecipeRow>(row)._count.ingredients },
      { key: "updated", label: "Geändert", sortKey: "updated", render: (row) => <DateTimeCell value={typed<RecipeRow>(row).updatedAt} /> },
    ],
    emptyText: "Rezepte entstehen in der App und erscheinen hier nach dem nächsten Sync.",
  },
  form: {
    fields: [
      { type: "text", name: "name", label: "Name", required: true, maxLength: 200 },
      { type: "number", name: "servings", label: "Portionen", required: true, min: 0.1, max: 1000 },
      { type: "textarea", name: "notes", label: "Notizen", maxLength: 4000 },
      { type: "image", name: "imageId", label: "Bild" },
    ],
    toValues: (row) => {
      const recipe = typed<RecipeRow>(row);
      return {
        name: recipe.name,
        servings: text(recipe.servings),
        notes: text(recipe.notes),
        imageId: text(recipe.imageId),
      };
    },
    toData: (values) => ({ ...values, imageId: (values.imageId as string | null) ?? null }),
  },
  detail: (row) => <RecipeIngredients recipeId={row.id} userId={typed<RecipeRow>(row).userId} />,
};

type WaterRow = Prisma.WaterEntryGetPayload<{
  include: { user: { select: { id: true; displayName: true } } };
}>;

export const water: ResourceDef = {
  slug: "water",
  model: "waterEntry",
  singular: "Wasser-Eintrag",
  plural: "Wasser-Einträge",
  description: "Erfasste Trinkmengen.",
  group: "Ernährung",
  scope: "user",
  softDelete: true,
  canCreate: false,
  canEdit: true,
  canDelete: true,
  auditViews: true,
  title: (row) => `${formatInteger(typed<WaterRow>(row).amountMl)} ml`,
  list: {
    include: userSelect,
    defaultSort: { key: "date", dir: "desc" },
    sorts: {
      date: (dir) => [{ date: dir }, { loggedAt: dir }],
      amount: (dir) => ({ amountMl: dir }),
    },
    filters: [userFilter, ...dayRangeFilters("date")],
    columns: [
      { key: "date", label: "Datum", sortKey: "date", render: (row) => <DayCell value={typed<WaterRow>(row).date} /> },
      { key: "user", label: "Nutzer", render: (row) => <UserCell user={typed<WaterRow>(row).user} /> },
      { key: "amount", label: "Menge (ml)", sortKey: "amount", align: "right", render: (row) => formatInteger(typed<WaterRow>(row).amountMl) },
      { key: "logged", label: "Erfasst um", render: (row) => <DateTimeCell value={typed<WaterRow>(row).loggedAt} /> },
    ],
    emptyText: "Sobald jemand in der App Wasser erfasst, erscheint der Eintrag hier.",
  },
  form: {
    fields: [
      { type: "date", name: "date", label: "Datum", required: true },
      { type: "number", name: "amountMl", label: "Menge", required: true, integer: true, min: 1, max: 10000, unit: "ml" },
      { type: "datetime", name: "loggedAt", label: "Erfasst um", required: true, help: "Schweizer Zeit." },
    ],
    toValues: (row) => {
      const entry = typed<WaterRow>(row);
      return { date: day(entry.date), amountMl: text(entry.amountMl), loggedAt: dateTimeLocal(entry.loggedAt) };
    },
    toData: (values) => values,
  },
};

type WeightRow = Prisma.WeightEntryGetPayload<{
  include: { user: { select: { id: true; displayName: true } } };
}>;

export const weight: ResourceDef = {
  slug: "weight",
  model: "weightEntry",
  singular: "Gewichts-Eintrag",
  plural: "Gewichts-Einträge",
  description: "Erfasstes Körpergewicht.",
  group: "Ernährung",
  scope: "user",
  softDelete: true,
  canCreate: false,
  canEdit: true,
  canDelete: true,
  auditViews: true,
  title: (row) => `${formatNumber(typed<WeightRow>(row).weightKg)} kg`,
  list: {
    include: userSelect,
    defaultSort: { key: "date", dir: "desc" },
    sorts: {
      date: (dir) => [{ date: dir }, { createdAt: dir }],
      weight: (dir) => ({ weightKg: dir }),
    },
    search: { placeholder: "Notiz", where: (query) => ({ note: contains(query) }) },
    filters: [userFilter, ...dayRangeFilters("date")],
    columns: [
      { key: "date", label: "Datum", sortKey: "date", render: (row) => <DayCell value={typed<WeightRow>(row).date} /> },
      { key: "user", label: "Nutzer", render: (row) => <UserCell user={typed<WeightRow>(row).user} /> },
      { key: "weight", label: "Gewicht (kg)", sortKey: "weight", align: "right", render: (row) => formatNumber(typed<WeightRow>(row).weightKg) },
      { key: "note", label: "Notiz", render: (row) => <Clip text={typed<WeightRow>(row).note} /> },
    ],
    emptyText: "Sobald jemand in der App sein Gewicht erfasst, erscheint der Eintrag hier.",
  },
  form: {
    fields: [
      { type: "date", name: "date", label: "Datum", required: true },
      { type: "number", name: "weightKg", label: "Gewicht", required: true, min: 20, max: 500, unit: "kg" },
      { type: "textarea", name: "note", label: "Notiz", maxLength: 500, rows: 3 },
    ],
    toValues: (row) => {
      const entry = typed<WeightRow>(row);
      return { date: day(entry.date), weightKg: text(entry.weightKg), note: text(entry.note) };
    },
    toData: (values) => values,
  },
};

type WorkoutRow = Prisma.WorkoutGetPayload<{
  include: {
    user: { select: { id: true; displayName: true } };
    _count: { select: { exercises: true } };
  };
}>;

export const workouts: ResourceDef = {
  slug: "workouts",
  model: "workout",
  singular: "Workout",
  plural: "Workouts",
  description: "Protokollierte Trainings mit Übungen und Sätzen.",
  group: "Training",
  scope: "user",
  softDelete: true,
  canCreate: false,
  canEdit: true,
  canDelete: true,
  auditViews: true,
  title: (row) => typed<WorkoutRow>(row).name,
  softDeleteCascade: (tx, row, now) => softDeleteWorkout(tx, row.id, now),
  list: {
    include: { ...userSelect, _count: { select: { exercises: { where: { deletedAt: null } } } } },
    defaultSort: { key: "date", dir: "desc" },
    sorts: {
      date: (dir) => [{ date: dir }, { createdAt: dir }],
      name: (dir) => ({ name: dir }),
    },
    search: {
      placeholder: "Name oder Notiz",
      where: (query) => ({ OR: [{ name: contains(query) }, { notes: contains(query) }] }),
    },
    filters: [
      userFilter,
      ...dayRangeFilters("date"),
      {
        name: "state",
        label: "Abschluss",
        type: "select",
        options: [
          { value: "finished", label: "Abgeschlossen" },
          { value: "open", label: "Offen" },
        ],
        where: (value) =>
          value === "finished"
            ? { finishedAt: { not: null } }
            : value === "open"
              ? { finishedAt: null }
              : undefined,
      },
    ],
    columns: [
      { key: "date", label: "Datum", sortKey: "date", render: (row) => <DayCell value={typed<WorkoutRow>(row).date} /> },
      { key: "user", label: "Nutzer", render: (row) => <UserCell user={typed<WorkoutRow>(row).user} /> },
      { key: "name", label: "Name", sortKey: "name", render: (row) => <span className="font-medium">{typed<WorkoutRow>(row).name}</span> },
      { key: "exercises", label: "Übungen", align: "right", render: (row) => typed<WorkoutRow>(row)._count.exercises },
      {
        key: "duration",
        label: "Dauer (min)",
        align: "right",
        render: (row) => {
          const workout = typed<WorkoutRow>(row);
          if (!workout.startedAt || !workout.finishedAt) return "–";
          return formatInteger((workout.finishedAt.getTime() - workout.startedAt.getTime()) / 60000);
        },
      },
      { key: "state", label: "Abschluss", render: (row) => <YesNo value={typed<WorkoutRow>(row).finishedAt !== null} yes="Abgeschlossen" no="Offen" /> },
    ],
    emptyText: "Workouts entstehen in der App und erscheinen hier nach dem nächsten Sync.",
  },
  form: {
    fields: [
      { type: "text", name: "name", label: "Name", required: true, maxLength: 120 },
      { type: "date", name: "date", label: "Datum", required: true },
      { type: "datetime", name: "startedAt", label: "Begonnen um", help: "Schweizer Zeit." },
      { type: "datetime", name: "finishedAt", label: "Beendet um", help: "Schweizer Zeit." },
      { type: "textarea", name: "notes", label: "Notizen", maxLength: 4000 },
    ],
    toValues: (row) => {
      const workout = typed<WorkoutRow>(row);
      return {
        name: workout.name,
        date: day(workout.date),
        startedAt: dateTimeLocal(workout.startedAt),
        finishedAt: dateTimeLocal(workout.finishedAt),
        notes: text(workout.notes),
      };
    },
    toData: (values) => {
      const startedAt = values.startedAt as Date | null;
      const finishedAt = values.finishedAt as Date | null;
      if (startedAt && finishedAt && finishedAt < startedAt) {
        throw new FieldError("finishedAt", "Das Ende liegt vor dem Beginn.");
      }
      return values;
    },
  },
  detail: (row) => <WorkoutSets workoutId={row.id} />,
};
