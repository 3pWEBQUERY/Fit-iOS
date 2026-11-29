import { ActionButton } from "@/components/admin/confirm-button";
import { FoodPicker } from "@/components/admin/food-picker";
import { InlineForm } from "@/components/admin/inline-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addIngredient, deleteIngredient, updateIngredient } from "@/lib/admin/nested-actions";
import { db } from "@/lib/db";
import { formatNumber } from "@/lib/labels";
import { NUTRIENT_KEYS, recipePer100g, type NutrientsPer100g } from "@/lib/nutrition";

/** Zutaten eines Rezepts: Menge ändern, entfernen, hinzufügen. */
export async function RecipeIngredients({ recipeId, userId }: { recipeId: string; userId: string }) {
  const ingredients = await db.recipeIngredient.findMany({
    where: { recipeId, deletedAt: null },
    include: { food: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const per100g = recipePer100g(
    ingredients.map((item) => ({
      grams: item.grams,
      per100g: Object.fromEntries(NUTRIENT_KEYS.map((key) => [key, item.food[key]])) as NutrientsPer100g,
    })),
  );
  const totalGrams = ingredients.reduce((sum, item) => sum + item.grams, 0);

  return (
    <section aria-labelledby="ingredients-heading" className="rounded-2xl border border-border bg-card p-5">
      <h2 id="ingredients-heading" className="font-semibold">
        Zutaten
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {per100g
          ? `Gesamt ${formatNumber(totalGrams)} g · pro 100 g: ${formatNumber(per100g.kcal)} kcal, ${formatNumber(per100g.proteinG)} g Protein, ${formatNumber(per100g.carbsG)} g Kohlenhydrate, ${formatNumber(per100g.fatG)} g Fett`
          : "Dieses Rezept hat noch keine Zutaten."}
      </p>

      {ingredients.length > 0 ? (
        <ul className="mt-4 divide-y divide-border">
          {ingredients.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{item.food.name}</p>
                <p className="text-xs text-muted-foreground">
                  {item.food.brand ?? "Ohne Marke"}
                  {item.food.kcal !== null ? ` · ${formatNumber(item.food.kcal)} kcal/100 g` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <InlineForm
                  action={updateIngredient.bind(null, item.id)}
                  label={`Menge von ${item.food.name} ändern`}
                  className="flex items-center gap-2"
                >
                  <Label htmlFor={`grams-${item.id}`} className="sr-only">
                    Menge von {item.food.name} in Gramm
                  </Label>
                  <Input
                    id={`grams-${item.id}`}
                    name="grams"
                    inputMode="decimal"
                    defaultValue={String(item.grams)}
                    className="h-8 w-24 tabular-nums"
                  />
                  <span className="text-sm text-muted-foreground">g</span>
                  <Button type="submit" variant="outline" size="sm">
                    Speichern
                  </Button>
                </InlineForm>
                <ActionButton
                  action={deleteIngredient.bind(null, item.id)}
                  variant="destructive"
                  confirm={{
                    title: "Zutat entfernen?",
                    description: `«${item.food.name}» wird aus dem Rezept entfernt. Bereits erfasste Mahlzeiten ändern sich nicht.`,
                    confirmLabel: "Entfernen",
                  }}
                >
                  Entfernen
                </ActionButton>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-5 border-t border-border pt-5">
        <h3 className="text-sm font-medium">Zutat hinzufügen</h3>
        <InlineForm
          action={addIngredient.bind(null, recipeId)}
          label="Zutat hinzufügen"
          className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
        >
          <FoodPicker
            name="foodId"
            label="Lebensmittel"
            initialId={null}
            initialLabel={null}
            ownerUserId={userId}
            required
          />
          <div className="space-y-1.5">
            <Label htmlFor="new-ingredient-grams">Menge (g)</Label>
            <Input id="new-ingredient-grams" name="grams" inputMode="decimal" className="h-9 w-28" />
          </div>
          <Button type="submit" size="lg">
            Hinzufügen
          </Button>
        </InlineForm>
      </div>
    </section>
  );
}
