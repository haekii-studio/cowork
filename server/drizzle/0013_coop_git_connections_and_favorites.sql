-- 0013_coop_git_connections_and_favorites.sql: Co-op 다중 Git 호스팅 1:N 연동, 개인 DB 앱 즐겨찾기, coop-app.json 보안 승인·재승인 경계

-- 1. 다중 Git 호스팅 연결 (GitHub App/PAT · GitLab · Gitea 1:N)
CREATE TABLE IF NOT EXISTS git_connections (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'gitlab', 'gitea')),
  auth_method TEXT NOT NULL DEFAULT 'pat' CHECK (auth_method IN ('pat', 'github_app')),
  base_url TEXT NOT NULL,
  allow_private_network BOOLEAN NOT NULL DEFAULT FALSE,
  token_encrypted TEXT NOT NULL,
  token_hint TEXT NOT NULL,
  app_id TEXT,
  installation_id TEXT,
  webhook_secret_encrypted TEXT NOT NULL,
  webhook_secret_hint TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  poll_interval_seconds INTEGER NOT NULL DEFAULT 300,
  verified_account TEXT,
  verified_at TIMESTAMPTZ,
  last_error TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_git_connections_active
  ON git_connections (provider, created_at)
  WHERE deleted_at IS NULL;

-- 2. 연결된 호스팅에서 추적할 저장소 목록
CREATE TABLE IF NOT EXISTS git_connection_repos (
  id UUID PRIMARY KEY,
  connection_id UUID NOT NULL REFERENCES git_connections(id) ON DELETE CASCADE,
  repo_full_name TEXT NOT NULL,
  clone_url TEXT NOT NULL,
  web_url TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_etag TEXT,
  last_synced_commit TEXT,
  last_synced_at TIMESTAMPTZ,
  last_sync_status TEXT NOT NULL DEFAULT 'idle' CHECK (last_sync_status IN ('idle', 'syncing', 'success', 'failed')),
  last_sync_error TEXT,
  last_sync_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_git_connection_repos_conn_repo
  ON git_connection_repos (connection_id, lower(repo_full_name));

CREATE INDEX IF NOT EXISTS idx_git_connection_repos_enabled
  ON git_connection_repos (connection_id, enabled);

-- 3. 개인별 DB 앱 즐겨찾기 (사이드바 하위 트리 · 모바일 최상단 우선 노출)
CREATE TABLE IF NOT EXISTS user_app_favorites (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  catalog_item_id UUID NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, catalog_item_id)
);

CREATE INDEX IF NOT EXISTS idx_user_app_favorites_user_pos
  ON user_app_favorites (user_id, position, created_at);

-- 4. catalog_items 출처·원본 Git 저장소 추적 컬럼
ALTER TABLE catalog_items
  ADD COLUMN IF NOT EXISTS source_repo_id UUID REFERENCES git_connection_repos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_path TEXT,
  ADD COLUMN IF NOT EXISTS source_origin TEXT NOT NULL DEFAULT 'org' CHECK (source_origin IN ('official', 'org', 'external'));

CREATE INDEX IF NOT EXISTS idx_catalog_items_source_repo
  ON catalog_items (source_repo_id)
  WHERE deleted_at IS NULL;

-- 5. app_manifests 능력 배지 · 최초 미설치 승인 · 스코프/Origin 변경 재승인 · 원본 연결 끊김 경고 컬럼
ALTER TABLE app_manifests
  ADD COLUMN IF NOT EXISTS capabilities TEXT[] NOT NULL DEFAULT ARRAY['ui']::text[],
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending_install', 'approved', 'pending_reapproval')),
  ADD COLUMN IF NOT EXISTS pending_manifest_json JSONB,
  ADD COLUMN IF NOT EXISTS source_repo_id UUID REFERENCES git_connection_repos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_path TEXT,
  ADD COLUMN IF NOT EXISTS source_disconnected BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS source_disconnected_reason TEXT;

-- 6. Haekii 공식 스킬 기본 공개 피드 시드 (이미 있으면 건너뜀)
INSERT INTO feed_sources (
  id,
  slug,
  name,
  repo_url,
  git_ref,
  paths,
  visibility,
  enabled
)
SELECT
  '00000000-0000-4000-8000-00000000f001'::uuid,
  'haekii-official',
  'Haekii 공식 스킬',
  'https://github.com/haekii-studio/skills',
  'main',
  ARRAY['skills', '.agents/skills']::text[],
  'public',
  TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM feed_sources WHERE slug = 'haekii-official' AND deleted_at IS NULL
);
