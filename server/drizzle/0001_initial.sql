-- Den Phase 1 (v0.1) 초기 스키마 마이그레이션
-- PostgreSQL 17 + pgvector + pg_trgm

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================================
-- 1. identity 컨텍스트 (사용자 · PAT · 프로젝트 화이트리스트)
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_active
  ON users (lower(email))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS personal_access_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  token_prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}',
  allowed_project_ids uuid[],
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pat_user_id ON personal_access_tokens (user_id);

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  repo_slug text,
  ontology_product_key text,
  marker_token text NOT NULL,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private', 'internal')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_projects_slug_active
  ON projects (slug)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS project_members (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('maintainer', 'member', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

-- ============================================================================
-- 2. ontology 컨텍스트 — 레이어 1 (엔티티 · 관계 · 리비전)
-- ============================================================================

CREATE TABLE IF NOT EXISTS ontology_entities (
  id uuid PRIMARY KEY,
  entity_key text NOT NULL,
  namespace text NOT NULL CHECK (namespace IN ('infra', 'secret', 'product', 'policy', 'role', 'glossary', 'hr')),
  domain_group text NOT NULL CHECK (domain_group IN ('domains', 'accounts', 'secrets', 'products', 'policies', 'roles', 'glossary', 'hr')),
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'needs-review' CHECK (status IN ('verified', 'inferred', 'needs-review')),
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_text text NOT NULL DEFAULT '',
  embedding vector(1536),
  current_revision_no integer NOT NULL DEFAULT 1,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ontology_entities_key_active
  ON ontology_entities (entity_key)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ontology_entities_ns_status
  ON ontology_entities (namespace, status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ontology_entities_search_trgm
  ON ontology_entities USING gin (search_text gin_trgm_ops);

CREATE TABLE IF NOT EXISTS ontology_relations (
  id uuid PRIMARY KEY,
  from_entity_id uuid NOT NULL REFERENCES ontology_entities(id) ON DELETE CASCADE,
  to_entity_id uuid NOT NULL REFERENCES ontology_entities(id) ON DELETE CASCADE,
  relation_type text NOT NULL,
  source_field text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ontology_relations_edge
  ON ontology_relations (from_entity_id, to_entity_id, relation_type, source_field);

CREATE INDEX IF NOT EXISTS idx_ontology_relations_to
  ON ontology_relations (to_entity_id);

CREATE INDEX IF NOT EXISTS idx_ontology_relations_from
  ON ontology_relations (from_entity_id);

CREATE TABLE IF NOT EXISTS ontology_revisions (
  id uuid PRIMARY KEY,
  entity_id uuid NOT NULL REFERENCES ontology_entities(id) ON DELETE CASCADE,
  revision_no integer NOT NULL,
  change_type text NOT NULL CHECK (change_type IN ('created', 'updated', 'status_changed', 'imported', 'rolled_back', 'proposed', 'deleted')),
  status_snapshot text NOT NULL CHECK (status_snapshot IN ('verified', 'inferred', 'needs-review')),
  attributes_snapshot jsonb NOT NULL,
  diff_summary text,
  reason text,
  actor_id uuid,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ontology_revisions_entity_rev
  ON ontology_revisions (entity_id, revision_no);

-- ============================================================================
-- 3. catalog 컨텍스트 — 레이어 2 (피드 소스 · 마켓 항목 · 첨부 파일 · 참조 · 번들)
-- ============================================================================

CREATE TABLE IF NOT EXISTS feed_sources (
  id uuid PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  repo_url text NOT NULL,
  git_ref text NOT NULL DEFAULT 'main',
  paths text[] NOT NULL,
  product_entity_key text,
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'org_private')),
  enabled boolean NOT NULL DEFAULT true,
  last_synced_commit text,
  last_synced_at timestamptz,
  last_sync_status text NOT NULL DEFAULT 'idle' CHECK (last_sync_status IN ('idle', 'syncing', 'success', 'failed')),
  last_sync_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_feed_sources_slug_active
  ON feed_sources (slug)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS catalog_items (
  id uuid PRIMARY KEY,
  item_type text NOT NULL CHECK (item_type IN ('skill', 'mcp', 'bundle')),
  slug text NOT NULL,
  canonical_key text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  visibility text NOT NULL DEFAULT 'org_private' CHECK (visibility IN ('public', 'org_private')),
  origin text NOT NULL DEFAULT 'local' CHECK (origin IN ('local', 'synced')),
  feed_source_id uuid REFERENCES feed_sources(id) ON DELETE SET NULL,
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('dev', 'ops', 'docs', 'all')),
  autonomy text CHECK (autonomy IS NULL OR autonomy IN ('advisory', 'draft', 'execute')),
  tier text CHECK (tier IS NULL OR tier IN ('core', 'domain', 'product')),
  status text NOT NULL DEFAULT 'needs-review' CHECK (status IN ('verified', 'inferred', 'needs-review')),
  version text NOT NULL DEFAULT '0.1.0',
  icon_url text,
  homepage_url text,
  screenshots jsonb NOT NULL DEFAULT '[]'::jsonb,
  activation jsonb NOT NULL DEFAULT '{}'::jsonb,
  tags text[] NOT NULL DEFAULT '{}',
  spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_body text,
  content_hash text,
  search_text text NOT NULL DEFAULT '',
  embedding vector(1536),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_items_canonical_active
  ON catalog_items (canonical_key)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_items_type_vis_status
  ON catalog_items (item_type, visibility, status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_items_search_trgm
  ON catalog_items USING gin (search_text gin_trgm_ops);

CREATE TABLE IF NOT EXISTS catalog_skill_files (
  id uuid PRIMARY KEY,
  catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  rel_path text NOT NULL,
  content text NOT NULL,
  content_hash text NOT NULL,
  line_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_skill_files_item_path
  ON catalog_skill_files (catalog_item_id, rel_path);

CREATE TABLE IF NOT EXISTS catalog_entity_refs (
  id uuid PRIMARY KEY,
  catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  target_entity_key text NOT NULL,
  ref_field text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_entity_refs_edge
  ON catalog_entity_refs (catalog_item_id, target_entity_key, ref_field);

CREATE INDEX IF NOT EXISTS idx_catalog_entity_refs_target
  ON catalog_entity_refs (target_entity_key);

CREATE TABLE IF NOT EXISTS catalog_bundle_members (
  bundle_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  member_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  PRIMARY KEY (bundle_item_id, member_item_id)
);

-- ============================================================================
-- 4. mcp 컨텍스트 — 레이어 3 감사 로그
-- ============================================================================

CREATE TABLE IF NOT EXISTS mcp_audit_logs (
  id uuid PRIMARY KEY,
  trace_id text NOT NULL,
  user_id uuid,
  pat_id uuid,
  project_slug text,
  guard_mode text NOT NULL CHECK (guard_mode IN ('project_query', 'marker_verified', 'initialize_open', 'rejected')),
  method text NOT NULL,
  target_name text,
  status text NOT NULL CHECK (status IN ('ok', 'denied', 'error')),
  latency_ms integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_created_at
  ON mcp_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_project
  ON mcp_audit_logs (project_slug, created_at DESC);
