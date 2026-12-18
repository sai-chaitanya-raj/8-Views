CREATE TABLE IF NOT EXISTS "activity_logs" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "client_id" BIGINT NOT NULL,
  "actor_id" BIGINT,
  "actor_name" VARCHAR(150),
  "action" VARCHAR(64) NOT NULL,
  "category" VARCHAR(20) NOT NULL,
  "entity_type" VARCHAR(32) NOT NULL,
  "entity_id" BIGINT,
  "description" VARCHAR(500) NOT NULL,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_activity_logs_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "fk_activity_logs_client" FOREIGN KEY ("client_id", "agency_id") REFERENCES "clients"("id", "agency_id") ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "fk_activity_logs_actor" FOREIGN KEY ("actor_id", "agency_id") REFERENCES "users"("id", "agency_id") ON DELETE SET NULL ON UPDATE NO ACTION,
  CONSTRAINT "chk_activity_logs_category" CHECK ("category" IN ('client', 'task', 'note'))
);

CREATE INDEX IF NOT EXISTS "idx_activity_logs_agency_client_created"
  ON "activity_logs" ("agency_id", "client_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "idx_activity_logs_agency_client_category_created"
  ON "activity_logs" ("agency_id", "client_id", "category", "created_at" DESC, "id" DESC);
