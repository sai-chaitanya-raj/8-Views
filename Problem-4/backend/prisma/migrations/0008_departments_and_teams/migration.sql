CREATE TABLE IF NOT EXISTS "departments" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "description" TEXT,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_departments_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "uq_departments_id_agency" UNIQUE ("id", "agency_id"),
  CONSTRAINT "uq_departments_agency_name" UNIQUE ("agency_id", "name"),
  CONSTRAINT "chk_departments_name_nonempty" CHECK (length(btrim("name")) > 0),
  CONSTRAINT "chk_departments_status" CHECK ("status" IN ('ACTIVE', 'INACTIVE'))
);

CREATE INDEX IF NOT EXISTS "idx_departments_agency_status"
  ON "departments" ("agency_id", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "uq_departments_agency_lower_name"
  ON "departments" ("agency_id", LOWER(btrim("name")));

CREATE TABLE IF NOT EXISTS "teams" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "department_id" BIGINT NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "description" TEXT,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_teams_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_teams_department" FOREIGN KEY ("department_id", "agency_id") REFERENCES "departments"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "uq_teams_id_agency" UNIQUE ("id", "agency_id"),
  CONSTRAINT "uq_teams_dept_name" UNIQUE ("department_id", "name"),
  CONSTRAINT "chk_teams_name_nonempty" CHECK (length(btrim("name")) > 0),
  CONSTRAINT "chk_teams_status" CHECK ("status" IN ('ACTIVE', 'INACTIVE'))
);

CREATE INDEX IF NOT EXISTS "idx_teams_agency_department"
  ON "teams" ("agency_id", "department_id");

CREATE INDEX IF NOT EXISTS "idx_teams_agency_status"
  ON "teams" ("agency_id", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "uq_teams_dept_lower_name"
  ON "teams" ("department_id", LOWER(btrim("name")));

CREATE TABLE IF NOT EXISTS "team_memberships" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "team_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "removed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_team_memberships_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_team_memberships_team" FOREIGN KEY ("team_id", "agency_id") REFERENCES "teams"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_team_memberships_user" FOREIGN KEY ("user_id", "agency_id") REFERENCES "users"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "uq_team_memberships_team_user" UNIQUE ("team_id", "user_id"),
  CONSTRAINT "chk_team_memberships_status" CHECK ("status" IN ('ACTIVE', 'INACTIVE', 'REMOVED'))
);

CREATE INDEX IF NOT EXISTS "idx_team_memberships_agency_team"
  ON "team_memberships" ("agency_id", "team_id", "status");

CREATE INDEX IF NOT EXISTS "idx_team_memberships_agency_user"
  ON "team_memberships" ("agency_id", "user_id", "status");

CREATE TABLE IF NOT EXISTS "team_managers" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "team_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_team_managers_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_team_managers_team" FOREIGN KEY ("team_id", "agency_id") REFERENCES "teams"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "fk_team_managers_user" FOREIGN KEY ("user_id", "agency_id") REFERENCES "users"("id", "agency_id") ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "uq_team_managers_team_user" UNIQUE ("team_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "idx_team_managers_agency_team"
  ON "team_managers" ("agency_id", "team_id");

CREATE INDEX IF NOT EXISTS "idx_team_managers_agency_user"
  ON "team_managers" ("agency_id", "user_id");
