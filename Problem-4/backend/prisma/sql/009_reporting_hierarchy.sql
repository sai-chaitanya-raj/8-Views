ALTER TABLE "agency_memberships"
  ADD COLUMN IF NOT EXISTS "reports_to_membership_id" BIGINT,
  ADD COLUMN IF NOT EXISTS "job_title" VARCHAR(150);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'agency_memberships'
      AND c.conname = 'fk_memberships_reports_to'
  ) THEN
    ALTER TABLE "agency_memberships"
      ADD CONSTRAINT "fk_memberships_reports_to"
      FOREIGN KEY ("reports_to_membership_id", "agency_id")
      REFERENCES "agency_memberships"("id", "agency_id")
      ON DELETE RESTRICT
      ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'agency_memberships'
      AND c.conname = 'chk_memberships_no_self_report'
  ) THEN
    ALTER TABLE "agency_memberships"
      ADD CONSTRAINT "chk_memberships_no_self_report"
      CHECK ("reports_to_membership_id" IS NULL OR "reports_to_membership_id" <> "id");
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_memberships_agency_reports_to"
  ON "agency_memberships" ("agency_id", "reports_to_membership_id");

CREATE INDEX IF NOT EXISTS "idx_memberships_agency_job_title"
  ON "agency_memberships" ("agency_id", "job_title");

ALTER TABLE "activity_logs"
  ALTER COLUMN "client_id" DROP NOT NULL;

ALTER TABLE "activity_logs"
  DROP CONSTRAINT IF EXISTS "chk_activity_logs_category";

ALTER TABLE "activity_logs"
  ADD CONSTRAINT "chk_activity_logs_category"
  CHECK ("category" IN ('client', 'task', 'note', 'hierarchy'));

CREATE INDEX IF NOT EXISTS "idx_activity_logs_agency_category_created"
  ON "activity_logs" ("agency_id", "category", "created_at" DESC, "id" DESC);
