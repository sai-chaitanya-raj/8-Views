CREATE TABLE IF NOT EXISTS "client_notes" (
  "id" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "agency_id" BIGINT NOT NULL,
  "client_id" BIGINT NOT NULL,
  "author_id" BIGINT NOT NULL,
  "content" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT "fk_client_notes_client" FOREIGN KEY ("client_id", "agency_id") REFERENCES "clients"("id", "agency_id") ON UPDATE NO ACTION,
  CONSTRAINT "fk_client_notes_author" FOREIGN KEY ("author_id", "agency_id") REFERENCES "users"("id", "agency_id") ON UPDATE NO ACTION,
  CONSTRAINT "uq_client_notes_id_agency" UNIQUE ("id", "agency_id"),
  CONSTRAINT "chk_client_notes_content_nonempty" CHECK (length(btrim("content")) > 0)
);

CREATE INDEX IF NOT EXISTS "idx_client_notes_agency_client_created"
  ON "client_notes" ("agency_id", "client_id", "created_at" DESC, "id" DESC);
