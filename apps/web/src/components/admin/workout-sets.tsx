import { ActionButton } from "@/components/admin/confirm-button";
import { InlineForm } from "@/components/admin/inline-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteSet, deleteWorkoutExercise, updateSet } from "@/lib/admin/nested-actions";
import { db } from "@/lib/db";
import { formatInteger } from "@/lib/labels";

/** Übungen und Sätze eines Workouts: Werte korrigieren oder entfernen. */
export async function WorkoutSets({ workoutId }: { workoutId: string }) {
  const exercises = await db.workoutExercise.findMany({
    where: { workoutId, deletedAt: null },
    include: {
      sets: { where: { deletedAt: null }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  const volume = exercises
    .flatMap((exercise) => exercise.sets)
    .filter((set) => set.completed)
    .reduce((sum, set) => sum + (set.reps ?? 0) * (set.weightKg ?? 0), 0);

  return (
    <section aria-labelledby="sets-heading" className="rounded-2xl border border-border bg-card p-5">
      <h2 id="sets-heading" className="font-semibold">
        Übungen und Sätze
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {exercises.length === 0
          ? "Dieses Workout enthält noch keine Übungen."
          : `Trainingsvolumen der abgeschlossenen Sätze: ${formatInteger(volume)} kg`}
      </p>

      <div className="mt-4 space-y-5">
        {exercises.map((exercise) => (
          <div key={exercise.id} className="rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium">{exercise.exerciseName}</h3>
              <ActionButton
                action={deleteWorkoutExercise.bind(null, exercise.id)}
                variant="destructive"
                confirm={{
                  title: "Übung entfernen?",
                  description: `«${exercise.exerciseName}» wird mit allen Sätzen aus diesem Workout entfernt.`,
                  confirmLabel: "Entfernen",
                }}
              >
                Übung entfernen
              </ActionButton>
            </div>
            {exercise.sets.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Keine Sätze erfasst.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {exercise.sets.map((set, index) => (
                  <li key={set.id} className="flex flex-wrap items-center gap-2">
                    <span className="w-14 text-sm text-muted-foreground">Satz {index + 1}</span>
                    <InlineForm
                      action={updateSet.bind(null, set.id)}
                      label={`Satz ${index + 1} von ${exercise.exerciseName} ändern`}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <Label htmlFor={`weight-${set.id}`} className="sr-only">
                        Gewicht in Kilogramm
                      </Label>
                      <Input
                        id={`weight-${set.id}`}
                        name="weightKg"
                        inputMode="decimal"
                        defaultValue={set.weightKg === null ? "" : String(set.weightKg)}
                        className="h-8 w-20 tabular-nums"
                      />
                      <span className="text-sm text-muted-foreground">kg ×</span>
                      <Label htmlFor={`reps-${set.id}`} className="sr-only">
                        Wiederholungen
                      </Label>
                      <Input
                        id={`reps-${set.id}`}
                        name="reps"
                        inputMode="numeric"
                        defaultValue={set.reps === null ? "" : String(set.reps)}
                        className="h-8 w-16 tabular-nums"
                      />
                      <span className="text-sm text-muted-foreground">Wdh.</span>
                      <label className="flex items-center gap-1.5 text-sm">
                        <input
                          type="checkbox"
                          name="completed"
                          defaultChecked={set.completed}
                          className="size-4 accent-[var(--primary)]"
                        />
                        Abgeschlossen
                      </label>
                      <Button type="submit" variant="outline" size="sm">
                        Speichern
                      </Button>
                    </InlineForm>
                    <ActionButton
                      action={deleteSet.bind(null, set.id)}
                      variant="ghost"
                      confirm={{
                        title: "Satz löschen?",
                        description: `Satz ${index + 1} von «${exercise.exerciseName}» wird gelöscht.`,
                        confirmLabel: "Löschen",
                      }}
                    >
                      Löschen
                    </ActionButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
