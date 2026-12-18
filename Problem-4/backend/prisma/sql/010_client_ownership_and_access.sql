ALTER TABLE "clients"
  ADD COLUMN IF NOT EXISTS "owner_user_id" BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = current_schema()
      AND t.relname = 'clients'
      AND c.conname = 'fk_clients_owner_user'
  ) THEN
    ALTER TABLE "clients"
      ADD CONSTRAINT "fk_clients_owner_user"
      FOREIGN KEY ("owner_user_id", "agency_id")
      REFERENCES "users"("id", "agency_id")
      ON DELETE RESTRICT
      ON UPDATE NO ACTION;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_clients_agency_owner"
  ON "clients" ("agency_id", "owner_user_id");

CREATE TABLE IF NOT EXISTS "client_memberships" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "client_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "access_level" VARCHAR(20) NOT NULL DEFAULT 'VIEW',
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "revoked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_client_memberships_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_client_memberships_client" FOREIGN KEY ("client_id", "agency_id") REFERENCES "clients"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_client_memberships_user" FOREIGN KEY ("user_id", "agency_id") REFERENCES "users"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "uq_client_memberships_client_user" UNIQUE ("client_id", "user_id"),
  CONSTRAINT "chk_client_memberships_access_level" CHECK ("access_level" IN ('VIEW', 'EDIT', 'MANAGE')),
  CONSTRAINT "chk_client_memberships_status" CHECK ("status" IN ('ACTIVE', 'REVOKED'))
);

CREATE INDEX IF NOT EXISTS "idx_client_memberships_agency_client_status"
  ON "client_memberships" ("agency_id", "client_id", "status");

CREATE INDEX IF NOT EXISTS "idx_client_memberships_agency_user_status"
  ON "client_memberships" ("agency_id", "user_id", "status");

CREATE TABLE IF NOT EXISTS "client_team_memberships" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "client_id" BIGINT NOT NULL,
  "team_id" BIGINT NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "removed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_client_team_memberships_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_client_team_memberships_client" FOREIGN KEY ("client_id", "agency_id") REFERENCES "clients"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_client_team_memberships_team" FOREIGN KEY ("team_id", "agency_id") REFERENCES "teams"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "uq_client_team_memberships_client_team" UNIQUE ("client_id", "team_id"),
  CONSTRAINT "chk_client_team_memberships_status" CHECK ("status" IN ('ACTIVE', 'REMOVED'))
);

CREATE INDEX IF NOT EXISTS "idx_client_team_agency_client"
  ON "client_team_memberships" ("agency_id", "client_id", "status");

CREATE INDEX IF NOT EXISTS "idx_client_team_agency_team"
  ON "client_team_memberships" ("agency_id", "team_id", "status");
