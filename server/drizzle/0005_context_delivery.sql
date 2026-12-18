-- 관리형 컨텍스트·스킬 배포 (ADR-0004): guide 유형 확장, 버전 스냅샷, 프로젝트 바인딩, 역기여 제안 큐

ALTER TABLE catalog_items
  DROP CONSTRAINT IF EXISTS catalog_items_item_type_check;

ALTER TABLE catalog_items
  ADD CONSTRAINT catalog_items_item_type_check
  CHECK (item_type IN ('guide', 'skill', 'mcp', 'bundle'));

-- 1. 카탈로그 항목 버전별 불변 스냅샷 (Diff · 3-way 병합 · 변경 이력)
CREATE TABLE IF NOT EXISTS catalog_item_revisions (
  id uuid PRIMARY KEY,
  catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  version text NOT NULL,
  content_hash text NOT NULL,
  content_body text,
  files_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  changelog text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_item_revisions_item_version
  ON catalog_item_revisions (catalog_item_id, version);

CREATE INDEX IF NOT EXISTS idx_catalog_item_revisions_item_created
  ON catalog_item_revisions (catalog_item_id, created_at DESC);

-- 2. 프로젝트별 채택 컨텍스트 바인딩 (.agents/context.lock.json 동기화 현황)
CREATE TABLE IF NOT EXISTS project_context_bindings (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  target_path text NOT NULL,
  locked_version text NOT NULL,
  base_hash text NOT NULL,
  last_observed_hash text,
  mode text NOT NULL DEFAULT 'tracked' CHECK (mode IN ('tracked', 'frozen')),
  frozen_reason text,
  drift_status text NOT NULL DEFAULT 'up_to_date'
    CHECK (drift_status IN ('up_to_date', 'outdated', 'drifted', 'frozen')),
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  last_checked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_project_context_bindings_proj_item
  ON project_context_bindings (project_id, catalog_item_id);

CREATE INDEX IF NOT EXISTS idx_project_context_bindings_project
  ON project_context_bindings (project_id, drift_status);

-- 3. 프로젝트 로컬 개선안의 조직 표준 역기여 제안 큐
CREATE TABLE IF NOT EXISTS catalog_proposals (
  id uuid PRIMARY KEY,
  target_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  source_project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  base_version text NOT NULL,
  proposed_content_body text,
  proposed_files_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  published_version text,
  review_note text,
  proposed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_catalog_proposals_status_created
  ON catalog_proposals (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_proposals_item
  ON catalog_proposals (target_item_id, created_at DESC);
