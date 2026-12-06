-- Level 2: Indexes for fast 50,000+ client pagination and name search

-- 1. Partial composite index for active (non-archived) agency client pagination
-- Matches: WHERE agency_id = $1 AND archived_at IS NULL ORDER BY created_at DESC, id DESC
CREATE INDEX IF NOT EXISTS idx_clients_agency_active_created
  ON clients (agency_id, created_at DESC, id DESC)
  WHERE archived_at IS NULL;

-- 2. Trigram GIN index for fast case-insensitive substring search (ILIKE '%query%')
-- Standard B-tree indexes cannot accelerate leading-wildcard searches.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_clients_name_trgm
  ON clients USING GIN (name gin_trgm_ops);
