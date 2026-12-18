ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "priority" VARCHAR(20) NOT NULL DEFAULT 'medium';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'tasks'
      AND c.conname = 'chk_tasks_priority'
  ) THEN
    ALTER TABLE "tasks"
      ADD CONSTRAINT "chk_tasks_priority"
      CHECK ("priority" IN ('low', 'medium', 'high'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_tasks_agency_assignee_due"
  ON "tasks" ("agency_id", "assigned_to", "due_date")
  WHERE "due_date" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_tasks_agency_unscheduled"
  ON "tasks" ("agency_id", "created_at" DESC, "id" DESC)
  WHERE "due_date" IS NULL;
