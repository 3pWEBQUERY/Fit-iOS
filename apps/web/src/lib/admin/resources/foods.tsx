import type { Prisma } from "@/generated/prisma/client";
import { Badge } from "@/components/ui/badge";
import {
  DateTimeCell,
  Thumb,
  UserCell,
  YesNo,
  contains,
  imageFilter,
  typed,
  userFilter,
} from "@/lib/admin/resources/cells";
import { text } from "@/lib/admin/resources/engine";
import { FieldError, type FieldDef, type ResourceDef } from "@/lib/admin/resources/types";
import { FOOD_SOURCE_LABELS, formatNumber, options } from "@/lib/labels";
import { normalizeBarcode } from "@/lib/uuid";

type FoodRow = Prisma.FoodGetPayload<{
  include: { user: { select: { id: true; displayName: true } } };
}>;

const include = { user: { select: { id: true, displayName: true } } };

const nutrient = (name: string, label: string, unit: string, max: number): FieldDef => ({
  type: "number",
  name,
  label,
  unit,
  min: 0,
  max,
});

export const foods: ResourceDef = {
  slug: "foods",
  model: "food",
  singular: "Lebensmittel",
  plural: "Lebensmittel",
  description:
    "Eigene Datenbank: gepflegte Lebensmittel, Snapshots aus Open Food Facts und eigene Lebensmittel der Nutzerinnen und Nutzer.",
  group: "Ernährung",
  scope: "mixed",
  softDelete: true,
  canCreate: true,
  canEdit: true,
  canDelete: true,
  title: (row) => {
    const food = typed<FoodRow>(row);
    return food.brand ? `${food.name} (${food.brand})` : food.name;
  },
  list: {
    include,
    defaultSort: { key: "updated", dir: "desc" },
    sorts: {
      name: (dir) => ({ name: dir }),
      kcal: (dir) => ({ kcal: { sort: dir, nulls: "last" } }),
      updated: (dir) => ({ updatedAt: dir }),
    },
    search: {
      placeholder: "Name, Marke oder Barcode",
      where: (query) => ({
        OR: [{ name: contains(query) }, { brand: contains(query) }, { barcode: query.replace(/\s/g, "") }],
      }),
    },
    filters: [
      {
        name: "source",
        label: "Quelle",
        type: "select",
        options: options(FOOD_SOURCE_LABELS),
        where: (value) => (value in FOOD_SOURCE_LABELS ? { source: value } : undefined),
      },
      {
        name: "verified",
        label: "Geprüft",
        type: "select",
        options: [
          { value: "yes", label: "Geprüft" },
          { value: "no", label: "Ungeprüft" },
        ],
        where: (value) =>
          value === "yes" ? { verified: true } : value === "no" ? { verified: false } : undefined,
      },
      imageFilter,
      userFilter,
    ],
    columns: [
      {
        key: "image",
        label: "Bild",
        render: (row) => {
          const food = typed<FoodRow>(row);
          return <Thumb mediaId={food.imageId} alt={`Bild von ${food.name}`} />;
        },
      },
      {
        key: "name",
        label: "Name",
        sortKey: "name",
        render: (row) => {
          const food = typed<FoodRow>(row);
          return (
            <div className="min-w-44">
              <span className="block font-medium">{food.name}</span>
              <span className="block text-xs text-muted-foreground">
                {[food.brand, food.barcode].filter(Boolean).join(" · ") || "Ohne Marke"}
              </span>
            </div>
          );
        },
      },
      {
        key: "source",
        label: "Quelle",
        render: (row) => <Badge variant="secondary">{FOOD_SOURCE_LABELS[typed<FoodRow>(row).source]}</Badge>,
      },
      {
        key: "kcal",
        label: "kcal / 100 g",
        sortKey: "kcal",
        align: "right",
        render: (row) => formatNumber(typed<FoodRow>(row).kcal),
      },
      {
        key: "macros",
        label: "P / K / F (g)",
        align: "right",
        render: (row) => {
          const food = typed<FoodRow>(row);
          return `${formatNumber(food.proteinG)} / ${formatNumber(food.carbsG)} / ${formatNumber(food.fatG)}`;
        },
      },
      {
        key: "verified",
        label: "Geprüft",
        render: (row) => <YesNo value={typed<FoodRow>(row).verified} yes="Geprüft" no="Ungeprüft" />,
      },
      { key: "user", label: "Gehört", render: (row) => <UserCell user={typed<FoodRow>(row).user} /> },
      {
        key: "updated",
        label: "Geändert",
        sortKey: "updated",
        render: (row) => <DateTimeCell value={typed<FoodRow>(row).updatedAt} />,
      },
    ],
    emptyText:
      "Lege das erste Lebensmittel an. Snapshots aus Open Food Facts erscheinen automatisch, sobald jemand einen Barcode scannt.",
  },
  form: {
    include,
    imageAccess: "AUTHENTICATED",
    fields: [
      { type: "text", name: "name", label: "Name", required: true, maxLength: 200 },
      { type: "text", name: "brand", label: "Marke", maxLength: 200 },
      {
        type: "text",
        name: "barcode",
        label: "Barcode",
        pattern: "[0-9 ]{6,20}",
        placeholder: "z. B. 7610200337450",
        help: "EAN oder UPC, nur Ziffern.",
      },
      { type: "number", name: "servingSizeG", label: "Portionsgrösse", unit: "g", min: 0.1, max: 10000 },
      { type: "text", name: "servingLabel", label: "Portionsbezeichnung", maxLength: 80, placeholder: "z. B. 1 Riegel" },
      nutrient("kcal", "Energie pro 100 g", "kcal", 1000),
      nutrient("proteinG", "Protein pro 100 g", "g", 100),
      nutrient("carbsG", "Kohlenhydrate pro 100 g", "g", 100),
      nutrient("sugarG", "davon Zucker pro 100 g", "g", 100),
      nutrient("fatG", "Fett pro 100 g", "g", 100),
      nutrient("saturatedFatG", "davon gesättigte Fette pro 100 g", "g", 100),
      nutrient("fiberG", "Ballaststoffe pro 100 g", "g", 100),
      nutrient("saltG", "Salz pro 100 g", "g", 100),
      {
        type: "boolean",
        name: "verified",
        label: "Geprüft",
        help: "Geprüfte Lebensmittel stehen in der Suche oben. Geprüfte Open-Food-Facts-Snapshots überschreibt die App nicht mehr.",
      },
      { type: "image", name: "imageId", label: "Bild" },
    ],
    createValues: () => ({ verified: true }),
    toValues: (row) => {
      const food = typed<FoodRow>(row);
      return {
        name: food.name,
        brand: text(food.brand),
        barcode: text(food.barcode),
        servingSizeG: text(food.servingSizeG),
        servingLabel: text(food.servingLabel),
        kcal: text(food.kcal),
        proteinG: text(food.proteinG),
        carbsG: text(food.carbsG),
        sugarG: text(food.sugarG),
        fatG: text(food.fatG),
        saturatedFatG: text(food.saturatedFatG),
        fiberG: text(food.fiberG),
        saltG: text(food.saltG),
        verified: food.verified,
        imageId: text(food.imageId),
      };
    },
    toData: (values, { existing }) => {
      const rawBarcode = values.barcode as string | null;
      const barcode = rawBarcode ? normalizeBarcode(rawBarcode) : null;
      if (rawBarcode && !barcode) throw new FieldError("barcode", "Das ist kein gültiger Barcode.");
      const sugar = values.sugarG as number | null;
      const carbs = values.carbsG as number | null;
      if (sugar !== null && carbs !== null && sugar > carbs) {
        throw new FieldError("sugarG", "Zucker kann nicht höher sein als die Kohlenhydrate.");
      }
      const saturated = values.saturatedFatG as number | null;
      const fat = values.fatG as number | null;
      if (saturated !== null && fat !== null && saturated > fat) {
        throw new FieldError("saturatedFatG", "Gesättigte Fette können nicht höher sein als das Fett.");
      }
      const data = { ...values, barcode, imageId: (values.imageId as string | null) ?? null };
      return existing ? data : { ...data, source: "ADMIN", userId: null };
    },
  },
};
