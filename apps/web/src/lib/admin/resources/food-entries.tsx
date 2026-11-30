import type { Prisma } from "@/generated/prisma/client";
import {
  Clip,
  DateTimeCell,
  DayCell,
  Thumb,
  UserCell,
  contains,
  dayRangeFilters,
  imageFilter,
  typed,
  userFilter,
} from "@/lib/admin/resources/cells";
import { day, text } from "@/lib/admin/resources/engine";
import { FieldError, type ResourceDef } from "@/lib/admin/resources/types";
import { MEAL_LABELS, formatNumber, options } from "@/lib/labels";
import {
  NUTRIENT_KEYS,
  computeTotals,
  scaleTotals,
  type NutrientTotals,
  type NutrientsPer100g,
} from "@/lib/nutrition";

type EntryRow = Prisma.FoodEntryGetPayload<{
  include: {
    user: { select: { id: true; displayName: true } };
    food: { select: { id: true; name: true; brand: true } };
  };
}>;

const include = {
  user: { select: { id: true, displayName: true } },
  food: { select: { id: true, name: true, brand: true } },
};

function totalsOf(entry: EntryRow): NutrientTotals {
  return {
    kcal: entry.kcal,
    proteinG: entry.proteinG,
    carbsG: entry.carbsG,
    sugarG: entry.sugarG,
    fatG: entry.fatG,
    saturatedFatG: entry.saturatedFatG,
    fiberG: entry.fiberG,
    saltG: entry.saltG,
  };
}

const NUTRIENT_LABELS: Record<(typeof NUTRIENT_KEYS)[number], string> = {
  kcal: "Energie (kcal)",
  proteinG: "Protein (g)",
  carbsG: "Kohlenhydrate (g)",
  sugarG: "davon Zucker (g)",
  fatG: "Fett (g)",
  saturatedFatG: "davon gesättigt (g)",
  fiberG: "Ballaststoffe (g)",
  saltG: "Salz (g)",
};

export const foodEntries: ResourceDef = {
  slug: "food-entries",
  model: "foodEntry",
  singular: "Foodtracker-Eintrag",
  plural: "Foodtracker-Einträge",
  description: "Alles, was Nutzerinnen und Nutzer in der App als Mahlzeit erfasst haben.",
  group: "Ernährung",
  scope: "user",
  softDelete: true,
  canCreate: false,
  canEdit: true,
  canDelete: true,
  auditViews: true,
  title: (row) => {
    const entry = typed<EntryRow>(row);
    return `${entry.foodName}, ${formatNumber(entry.grams)} g`;
  },
  list: {
    include,
    defaultSort: { key: "date", dir: "desc" },
    sorts: {
      date: (dir) => [{ date: dir }, { createdAt: dir }],
      food: (dir) => ({ foodName: dir }),
      grams: (dir) => ({ grams: dir }),
      kcal: (dir) => ({ kcal: dir }),
      updated: (dir) => ({ updatedAt: dir }),
    },
    search: {
      placeholder: "Lebensmittel, Marke oder Notiz",
      where: (query) => ({
        OR: [
          { foodName: contains(query) },
          { brand: contains(query) },
          { note: contains(query) },
        ],
      }),
    },
    filters: [
      userFilter,
      ...dayRangeFilters("date"),
      {
        name: "meal",
        label: "Mahlzeit",
        type: "select",
        options: options(MEAL_LABELS),
        where: (value) => (value in MEAL_LABELS ? { meal: value } : undefined),
      },
      imageFilter,
    ],
    columns: [
      {
        key: "date",
        label: "Datum",
        sortKey: "date",
        render: (row) => <DayCell value={typed<EntryRow>(row).date} />,
      },
      { key: "user", label: "Nutzer", render: (row) => <UserCell user={typed<EntryRow>(row).user} /> },
      { key: "meal", label: "Mahlzeit", render: (row) => MEAL_LABELS[typed<EntryRow>(row).meal] },
      {
        key: "food",
        label: "Lebensmittel",
        sortKey: "food",
        render: (row) => {
          const entry = typed<EntryRow>(row);
          return (
            <div className="min-w-40">
              <span className="block font-medium">{entry.foodName}</span>
              {entry.brand ? (
                <span className="block text-xs text-muted-foreground">{entry.brand}</span>
              ) : null}
              {entry.note ? (
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  <Clip text={entry.note} max={60} />
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        key: "grams",
        label: "Gramm",
        sortKey: "grams",
        align: "right",
        render: (row) => formatNumber(typed<EntryRow>(row).grams),
      },
      {
        key: "kcal",
        label: "kcal",
        sortKey: "kcal",
        align: "right",
        render: (row) => formatNumber(typed<EntryRow>(row).kcal),
      },
      {
        key: "macros",
        label: "P / K / F (g)",
        align: "right",
        render: (row) => {
          const entry = typed<EntryRow>(row);
          return `${formatNumber(entry.proteinG)} / ${formatNumber(entry.carbsG)} / ${formatNumber(entry.fatG)}`;
        },
      },
      {
        key: "image",
        label: "Bild",
        render: (row) => {
          const entry = typed<EntryRow>(row);
          return <Thumb mediaId={entry.imageId} alt={`Foto zu ${entry.foodName}`} />;
        },
      },
      {
        key: "updated",
        label: "Geändert",
        sortKey: "updated",
        render: (row) => <DateTimeCell value={typed<EntryRow>(row).updatedAt} />,
      },
    ],
    emptyText: "Sobald jemand in der App eine Mahlzeit erfasst, erscheint sie hier automatisch.",
  },
  form: {
    include,
    fields: [
      { type: "date", name: "date", label: "Datum", required: true },
      { type: "select", name: "meal", label: "Mahlzeit", required: true, options: options(MEAL_LABELS) },
      {
        type: "food",
        name: "foodId",
        label: "Lebensmittel",
        help: "Bei einem anderen Lebensmittel werden die Nährwerte aus dessen 100-g-Werten neu berechnet.",
      },
      {
        type: "number",
        name: "grams",
        label: "Menge",
        required: true,
        min: 0.1,
        max: 100000,
        unit: "g",
        help: "Bei geänderter Menge werden die Nährwerte anteilig umgerechnet.",
      },
      { type: "textarea", name: "note", label: "Notiz", maxLength: 1000, rows: 3 },
      { type: "image", name: "imageId", label: "Foto" },
    ],
    toValues: (row) => {
      const entry = typed<EntryRow>(row);
      return {
        date: day(entry.date),
        meal: entry.meal,
        foodId: text(entry.foodId),
        grams: text(entry.grams),
        note: text(entry.note),
        imageId: text(entry.imageId),
      };
    },
    relationLabels: (row): Record<string, string> => {
      const entry = typed<EntryRow>(row);
      if (!entry.foodId) return {};
      const name = entry.food?.name ?? entry.foodName;
      const brand = entry.food?.brand ?? entry.brand;
      return { foodId: brand ? `${name} (${brand})` : name };
    },
    toData: async (values, { tx, existing }) => {
      if (!existing) throw new FieldError("", "Einträge entstehen in der App und nicht im Admin.");
      const entry = typed<EntryRow>(existing);
      const grams = values.grams as number;
      const foodId = (values.foodId as string | null) ?? null;
      const base = {
        date: values.date as Date,
        meal: values.meal as string,
        note: values.note as string | null,
        imageId: (values.imageId as string | null) ?? null,
        grams,
      };

      if (foodId && foodId !== entry.foodId) {
        const food = await tx.food.findUnique({ where: { id: foodId } });
        if (!food || food.deletedAt || (food.userId !== null && food.userId !== entry.userId)) {
          throw new FieldError("foodId", "Dieses Lebensmittel ist für diese Person nicht verfügbar.");
        }
        const per100g = Object.fromEntries(
          NUTRIENT_KEYS.map((key) => [key, food[key]]),
        ) as NutrientsPer100g;
        return {
          ...base,
          foodId,
          recipeId: null,
          foodName: food.name,
          brand: food.brand,
          ...computeTotals(per100g, grams),
        };
      }

      const totals = grams !== entry.grams ? scaleTotals(totalsOf(entry), entry.grams, grams) : {};
      return { ...base, foodId, ...totals };
    },
  },
  detail: (row) => {
    const entry = typed<EntryRow>(row);
    const totals = totalsOf(entry);
    return (
      <section aria-labelledby="snapshot-heading" className="rounded-2xl border border-border bg-card p-5">
        <h2 id="snapshot-heading" className="font-semibold">
          Nährwerte dieses Eintrags
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Gespeicherter Snapshot für {formatNumber(entry.grams)} g. Er wird beim Speichern neu
          berechnet, wenn sich Menge oder Lebensmittel ändern.
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {NUTRIENT_KEYS.map((key) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">{NUTRIENT_LABELS[key]}</dt>
              <dd className="font-medium tabular-nums" data-testid={`snapshot-${key}`}>
                {formatNumber(totals[key])}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    );
  },
};
