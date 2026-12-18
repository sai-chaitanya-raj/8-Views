CREATE TABLE IF NOT EXISTS "task_team_assignments" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "task_id" BIGINT NOT NULL,
  "team_id" BIGINT NOT NULL,
  "assigned_by" BIGINT,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "removed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_task_teams_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_task_teams_task" FOREIGN KEY ("task_id", "agency_id") REFERENCES "tasks"("id", "agency_id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "fk_task_teams_team" FOREIGN KEY ("team_id", "agency_id") REFERENCES "teams"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_task_teams_assigned_by" FOREIGN KEY ("assigned_by", "agency_id") REFERENCES "users"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "uq_task_team_assignments_task_team" UNIQUE ("task_id", "team_id"),
  CONSTRAINT "chk_task_team_assignments_status" CHECK ("status" IN ('ACTIVE', 'REMOVED'))
);

CREATE INDEX IF NOT EXISTS "idx_task_teams_agency_task_status"
  ON "task_team_assignments" ("agency_id", "task_id", "status");

CREATE INDEX IF NOT EXISTS "idx_task_teams_agency_team_status"
  ON "task_team_assignments" ("agency_id", "team_id", "status");
