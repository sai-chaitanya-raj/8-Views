DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'users'
      AND column_name = 'role'
  ) THEN
    INSERT INTO "agency_memberships" ("user_id", "agency_id", "role", "status")
    SELECT
      u."id",
      u."agency_id",
      CASE
        WHEN UPPER(u."role") IN ('ADMIN', 'MANAGER', 'EMPLOYEE', 'VIEWER') THEN UPPER(u."role")
        ELSE 'EMPLOYEE'
      END,
      'ACTIVE'
    FROM "users" u
    WHERE NOT EXISTS (
      SELECT 1
      FROM "agency_memberships" m
      WHERE m."user_id" = u."id"
        AND m."agency_id" = u."agency_id"
    );
  END IF;
END $$;

ALTER TABLE "agency_memberships"
  DROP CONSTRAINT IF EXISTS "fk_memberships_user";

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'agency_memberships'
      AND c.conname = 'fk_memberships_user_agency'
  ) THEN
    ALTER TABLE "agency_memberships"
      ADD CONSTRAINT "fk_memberships_user_agency"
      FOREIGN KEY ("user_id", "agency_id")
      REFERENCES "users"("id", "agency_id")
      ON DELETE CASCADE
      ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'agency_memberships'
      AND c.conname = 'uq_membership_user'
  ) THEN
    ALTER TABLE "agency_memberships"
      ADD CONSTRAINT "uq_membership_user" UNIQUE ("user_id");
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'agency_memberships'
      AND c.conname = 'uq_membership_id_agency'
  ) THEN
    ALTER TABLE "agency_memberships"
      ADD CONSTRAINT "uq_membership_id_agency" UNIQUE ("id", "agency_id");
  END IF;
END $$;

ALTER TABLE "users"
  DROP CONSTRAINT IF EXISTS "chk_users_role";

ALTER TABLE "users"
  DROP COLUMN IF EXISTS "role";
