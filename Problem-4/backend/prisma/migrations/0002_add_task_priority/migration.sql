ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "priority" VARCHAR(20) NOT NULL DEFAULT 'medium';

ALTER TABLE "tasks"
  ADD CONSTRAINT "chk_tasks_priority" CHECK ("priority" IN ('low', 'medium', 'high'));
