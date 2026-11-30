import type { Prisma } from "@/generated/prisma/client";
import { DateTimeCell, Thumb, YesNo, contains, typed } from "@/lib/admin/resources/cells";
import { text } from "@/lib/admin/resources/engine";
import { FieldError, type FilterDef, type ResourceDef } from "@/lib/admin/resources/types";
import { GUIDE_CATEGORY_LABELS, MUSCLE_GROUP_LABELS, options } from "@/lib/labels";

const publishedFilter: FilterDef = {
  name: "published",
  label: "Sichtbarkeit",
  type: "select",
  options: [
    { value: "yes", label: "Veröffentlicht" },
    { value: "no", label: "Entwurf" },
  ],
  where: (value) =>
    value === "yes" ? { isPublished: true } : value === "no" ? { isPublished: false } : undefined,
};

type ExerciseRow = Prisma.ExerciseGetPayload<object>;

export const exercises: ResourceDef = {
  slug: "exercises",
  model: "exercise",
  singular: "Übung",
  plural: "Übungen",
  description: "Übungsbibliothek der App mit Muskelgruppe und Ausführungstipps.",
  group: "Training",
  scope: "global",
  softDelete: true,
  canCreate: true,
  canEdit: true,
  canDelete: true,
  title: (row) => typed<ExerciseRow>(row).name,
  list: {
    defaultSort: { key: "name", dir: "asc" },
    sorts: {
      name: (dir) => ({ name: dir }),
      group: (dir) => [{ muscleGroup: dir }, { name: "asc" }],
      updated: (dir) => ({ updatedAt: dir }),
    },
    search: {
      placeholder: "Name oder Gerät",
      where: (query) => ({ OR: [{ name: contains(query) }, { equipment: contains(query) }] }),
    },
    filters: [
      {
        name: "group",
        label: "Muskelgruppe",
        type: "select",
        options: options(MUSCLE_GROUP_LABELS),
        where: (value) => (value in MUSCLE_GROUP_LABELS ? { muscleGroup: value } : undefined),
      },
      publishedFilter,
    ],
    columns: [
      { key: "image", label: "Bild", render: (row) => <Thumb mediaId={typed<ExerciseRow>(row).imageId} alt={`Bild zu ${typed<ExerciseRow>(row).name}`} /> },
      { key: "name", label: "Name", sortKey: "name", render: (row) => <span className="font-medium">{typed<ExerciseRow>(row).name}</span> },
      { key: "group", label: "Muskelgruppe", sortKey: "group", render: (row) => MUSCLE_GROUP_LABELS[typed<ExerciseRow>(row).muscleGroup] },
      { key: "equipment", label: "Gerät", render: (row) => typed<ExerciseRow>(row).equipment ?? "–" },
      { key: "published", label: "Sichtbarkeit", render: (row) => <YesNo value={typed<ExerciseRow>(row).isPublished} yes="Veröffentlicht" no="Entwurf" /> },
      { key: "updated", label: "Geändert", sortKey: "updated", render: (row) => <DateTimeCell value={typed<ExerciseRow>(row).updatedAt} /> },
    ],
    emptyText: "Die Bibliothek ist leer. Lege die erste Übung an.",
  },
  form: {
    imageAccess: "AUTHENTICATED",
    fields: [
      { type: "text", name: "name", label: "Name", required: true, maxLength: 200 },
      { type: "select", name: "muscleGroup", label: "Muskelgruppe", required: true, options: options(MUSCLE_GROUP_LABELS) },
      { type: "multiselect", name: "secondaryMuscles", label: "Weitere beteiligte Muskeln", options: options(MUSCLE_GROUP_LABELS) },
      { type: "text", name: "equipment", label: "Gerät", maxLength: 200, placeholder: "z. B. Langhantel, Flachbank", wide: true },
      { type: "textarea", name: "instructions", label: "Ausführung", required: true, maxLength: 4000, rows: 6 },
      { type: "lines", name: "tips", label: "Tipps", help: "Ein Tipp pro Zeile." },
      { type: "boolean", name: "isPublished", label: "In der App veröffentlicht" },
      { type: "image", name: "imageId", label: "Bild" },
    ],
    createValues: () => ({ isPublished: true, secondaryMuscles: [], tips: [] }),
    toValues: (row) => {
      const exercise = typed<ExerciseRow>(row);
      return {
        name: exercise.name,
        muscleGroup: exercise.muscleGroup,
        secondaryMuscles: exercise.secondaryMuscles,
        equipment: text(exercise.equipment),
        instructions: exercise.instructions,
        tips: exercise.tips,
        isPublished: exercise.isPublished,
        imageId: text(exercise.imageId),
      };
    },
    toData: (values) => ({ ...values, imageId: (values.imageId as string | null) ?? null }),
  },
};

type GuideRow = Prisma.GuideGetPayload<object>;

export const guides: ResourceDef = {
  slug: "guides",
  model: "guide",
  singular: "Guide",
  plural: "Guides",
  description: "Tipps nach Kategorie: Abnehmen, Muskelaufbau, Regeneration, Ernährung.",
  group: "Training",
  scope: "global",
  softDelete: true,
  canCreate: true,
  canEdit: true,
  canDelete: true,
  title: (row) => typed<GuideRow>(row).title,
  list: {
    defaultSort: { key: "category", dir: "asc" },
    sorts: {
      title: (dir) => ({ title: dir }),
      category: (dir) => [{ category: dir }, { position: "asc" }],
      updated: (dir) => ({ updatedAt: dir }),
    },
    search: {
      placeholder: "Titel oder Inhalt",
      where: (query) => ({
        OR: [{ title: contains(query) }, { summary: contains(query) }, { body: contains(query) }],
      }),
    },
    filters: [
      {
        name: "category",
        label: "Kategorie",
        type: "select",
        options: options(GUIDE_CATEGORY_LABELS),
        where: (value) => (value in GUIDE_CATEGORY_LABELS ? { category: value } : undefined),
      },
      publishedFilter,
    ],
    columns: [
      {
        key: "title",
        label: "Titel",
        sortKey: "title",
        render: (row) => {
          const guide = typed<GuideRow>(row);
          return (
            <div className="min-w-56">
              <span className="block font-medium">{guide.title}</span>
              <span className="block max-w-md whitespace-normal text-xs text-muted-foreground">{guide.summary}</span>
            </div>
          );
        },
      },
      { key: "category", label: "Kategorie", sortKey: "category", render: (row) => GUIDE_CATEGORY_LABELS[typed<GuideRow>(row).category] },
      { key: "position", label: "Position", align: "right", render: (row) => typed<GuideRow>(row).position },
      { key: "minutes", label: "Lesezeit (min)", align: "right", render: (row) => typed<GuideRow>(row).readingMinutes },
      { key: "published", label: "Sichtbarkeit", render: (row) => <YesNo value={typed<GuideRow>(row).isPublished} yes="Veröffentlicht" no="Entwurf" /> },
      { key: "updated", label: "Geändert", sortKey: "updated", render: (row) => <DateTimeCell value={typed<GuideRow>(row).updatedAt} /> },
    ],
    emptyText: "Noch keine Guides. Lege den ersten an.",
  },
  form: {
    imageAccess: "AUTHENTICATED",
    fields: [
      { type: "text", name: "title", label: "Titel", required: true, maxLength: 200 },
      {
        type: "text",
        name: "slug",
        label: "Kurzname",
        required: true,
        maxLength: 80,
        pattern: "[a-z0-9]+(?:-[a-z0-9]+)*",
        help: "Nur Kleinbuchstaben, Ziffern und Bindestriche, z. B. genug-trinken.",
      },
      { type: "select", name: "category", label: "Kategorie", required: true, options: options(GUIDE_CATEGORY_LABELS) },
      { type: "number", name: "position", label: "Position in der Kategorie", required: true, integer: true, min: 0, max: 1000 },
      { type: "number", name: "readingMinutes", label: "Lesezeit", required: true, integer: true, min: 1, max: 60, unit: "min" },
      { type: "boolean", name: "isPublished", label: "In der App veröffentlicht" },
      { type: "textarea", name: "summary", label: "Kurzbeschreibung", required: true, maxLength: 300, rows: 2 },
      { type: "markdown", name: "body", label: "Inhalt", required: true, maxLength: 20000, help: "Markdown: Überschriften mit ##, Listen mit -, Fett mit **Text**." },
      { type: "image", name: "imageId", label: "Bild" },
    ],
    createValues: () => ({ isPublished: false, position: "0", readingMinutes: "3" }),
    toValues: (row) => {
      const guide = typed<GuideRow>(row);
      return {
        title: guide.title,
        slug: guide.slug,
        category: guide.category,
        position: text(guide.position),
        readingMinutes: text(guide.readingMinutes),
        isPublished: guide.isPublished,
        summary: guide.summary,
        body: guide.body,
        imageId: text(guide.imageId),
      };
    },
    toData: async (values, { tx, existing }) => {
      const duplicate = await tx.guide.findFirst({
        where: { slug: values.slug as string, NOT: existing ? { id: existing.id } : undefined },
        select: { id: true },
      });
      if (duplicate) throw new FieldError("slug", "Dieser Kurzname ist bereits vergeben.");
      return { ...values, imageId: (values.imageId as string | null) ?? null };
    },
  },
};
