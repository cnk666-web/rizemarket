-- Rizeden Market self-hosted PostgreSQL schema
-- Stores all storefront & admin collections in a single indexed JSONB document table
-- compatible with the Express /api/db/* backend API.

CREATE TABLE IF NOT EXISTS app_documents (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (collection, id)
);

CREATE INDEX IF NOT EXISTS idx_app_documents_collection_created
  ON app_documents (collection, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_documents_collection_updated
  ON app_documents (collection, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_documents_data_gin
  ON app_documents USING GIN (data);
