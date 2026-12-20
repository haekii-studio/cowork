-- 0012_active_storage_blobs.sql: Rails Active Storage 3계층(Blobs · Variants · Attachments) 및 지배적 색상·WebP 썸네일 메타데이터

CREATE TABLE IF NOT EXISTS storage_blobs (
  id UUID PRIMARY KEY,
  storage_driver TEXT NOT NULL DEFAULT 'local_cas' CHECK (storage_driver IN ('local_cas', 's3', 'r2')),
  storage_key TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  dominant_color TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_storage_blobs_driver_checksum
  ON storage_blobs (storage_driver, checksum_sha256)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS storage_blob_variants (
  id UUID PRIMARY KEY,
  blob_id UUID NOT NULL REFERENCES storage_blobs(id) ON DELETE CASCADE,
  variation_digest TEXT NOT NULL,
  storage_driver TEXT NOT NULL DEFAULT 'local_cas' CHECK (storage_driver IN ('local_cas', 's3', 'r2')),
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_storage_blob_variants_blob_variation
  ON storage_blob_variants (blob_id, variation_digest);

CREATE TABLE IF NOT EXISTS storage_attachments (
  id UUID PRIMARY KEY,
  blob_id UUID NOT NULL REFERENCES storage_blobs(id) ON DELETE RESTRICT,
  owner_type TEXT NOT NULL,
  owner_id UUID NOT NULL,
  name TEXT NOT NULL DEFAULT 'attachment',
  position INTEGER NOT NULL DEFAULT 0,
  uploaded_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_storage_attachments_owner
  ON storage_attachments (owner_type, owner_id, name, position)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_storage_attachments_blob
  ON storage_attachments (blob_id)
  WHERE deleted_at IS NULL;

-- 기존 chat_attachments · app_files 테이블과 무중단 호환 브리지 컬럼 추가
ALTER TABLE chat_attachments
  ADD COLUMN IF NOT EXISTS blob_id UUID REFERENCES storage_blobs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dominant_color TEXT,
  ADD COLUMN IF NOT EXISTS has_thumbnail BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS has_display_variant BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE app_files
  ADD COLUMN IF NOT EXISTS blob_id UUID REFERENCES storage_blobs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS width INTEGER,
  ADD COLUMN IF NOT EXISTS height INTEGER,
  ADD COLUMN IF NOT EXISTS dominant_color TEXT,
  ADD COLUMN IF NOT EXISTS has_thumbnail BOOLEAN NOT NULL DEFAULT FALSE;
