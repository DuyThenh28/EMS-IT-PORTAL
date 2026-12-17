-- Full-text search GIN indexes for Request and knowledge_articles
-- Uses 'simple' dictionary (no language-specific stemming) for Vietnamese text
CREATE INDEX IF NOT EXISTS "requests_fts_idx"
  ON "Request" USING gin(to_tsvector('simple', title || ' ' || COALESCE(description, '')));

CREATE INDEX IF NOT EXISTS "knowledge_fts_idx"
  ON knowledge_articles USING gin(to_tsvector('simple', title || ' ' || content));
