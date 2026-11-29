-- Synchronisation: jede Änderung an einer synchronisierten Zeile erhält eine
-- neue, global aufsteigende Revisionsnummer und eine Server-Zeit. Der Cursor
-- von GET /api/v1/sync/pull ist die höchste gesehene Revisionsnummer.
CREATE SEQUENCE IF NOT EXISTS sync_rev_seq AS BIGINT;

CREATE OR REPLACE FUNCTION sync_touch() RETURNS trigger AS $$
BEGIN
  NEW."rev" := nextval('sync_rev_seq');
  NEW."updatedAt" := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'User', 'Food', 'Recipe', 'RecipeIngredient', 'FoodEntry', 'WaterEntry',
    'WeightEntry', 'Workout', 'WorkoutExercise', 'ExerciseSet', 'Exercise', 'Guide'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS sync_touch_trigger ON %I', t);
    EXECUTE format(
      'CREATE TRIGGER sync_touch_trigger BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION sync_touch()',
      t
    );
  END LOOP;
END;
$$;

-- Lebensmittelsuche: Trigramm-Index über Name und Marke.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE OR REPLACE FUNCTION food_search_text(name TEXT, brand TEXT) RETURNS TEXT AS $$
  SELECT lower(coalesce(name, '') || ' ' || coalesce(brand, ''));
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

CREATE INDEX IF NOT EXISTS "Food_search_trgm_idx"
  ON "Food" USING gin (food_search_text("name", "brand") gin_trgm_ops)
  WHERE "deletedAt" IS NULL;

-- Ein Open-Food-Facts-Snapshot pro Barcode.
CREATE UNIQUE INDEX IF NOT EXISTS "Food_off_barcode_key"
  ON "Food" ("barcode")
  WHERE "source" = 'OFF' AND "deletedAt" IS NULL;

-- Genau ein Ziel pro Meldung.
ALTER TABLE "Report" ADD CONSTRAINT "Report_target_check" CHECK (
  ("targetType" = 'POST' AND "postId" IS NOT NULL)
  OR ("targetType" = 'COMMENT' AND "commentId" IS NOT NULL)
  OR ("targetType" = 'USER' AND "targetUserId" IS NOT NULL)
);

-- Niemand blockiert sich selbst.
ALTER TABLE "Block" ADD CONSTRAINT "Block_not_self_check" CHECK ("blockerId" <> "blockedId");
