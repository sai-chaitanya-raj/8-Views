CREATE INDEX IF NOT EXISTS "idx_tasks_agency_assignee_due"
  ON "tasks" ("agency_id", "assigned_to", "due_date")
  WHERE "due_date" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_tasks_agency_unscheduled"
  ON "tasks" ("agency_id", "created_at" DESC, "id" DESC)
  WHERE "due_date" IS NULL;
