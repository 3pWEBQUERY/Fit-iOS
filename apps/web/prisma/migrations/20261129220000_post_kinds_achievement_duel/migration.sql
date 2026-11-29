-- Neue Beitragsarten. Eigene Migration, weil Postgres neue Enum-Werte erst
-- nach dem Commit verwenden lässt.
ALTER TYPE "PostKind" ADD VALUE 'ACHIEVEMENT';
ALTER TYPE "PostKind" ADD VALUE 'DUEL';
