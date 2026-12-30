-- ADR-0021: Git 호스팅 코어 소스 · 후보 활성화 · 무토큰 공개 소스/인덱스 · 사이드바 노출/개인 덮어쓰기

-- 1. git_connection_repos 확장 (후보 필터링 · 진단 캐시)
ALTER TABLE git_connection_repos
  ADD COLUMN IF NOT EXISTS activation_state text NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_git_connection_repos_activation_state'
      AND conrelid = 'git_connection_repos'::regclass
  ) THEN
    ALTER TABLE git_connection_repos
      ADD CONSTRAINT chk_git_connection_repos_activation_state
      CHECK (activation_state IN ('candidate', 'active', 'disabled'));
  END IF;
END $$;

ALTER TABLE git_connection_repos
  ADD COLUMN IF NOT EXISTS plugin_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS detected_manifests_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS diagnostics_json jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_git_connection_repos_activation_state
  ON git_connection_repos (connection_id, activation_state);

-- 2. feed_sources 확장 (무토큰 공개 URL · 공개 인덱스 레포)
ALTER TABLE feed_sources
  ADD COLUMN IF NOT EXISTS source_kind text NOT NULL DEFAULT 'repo';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_feed_sources_source_kind'
      AND conrelid = 'feed_sources'::regclass
  ) THEN
    ALTER TABLE feed_sources
      ADD CONSTRAINT chk_feed_sources_source_kind
      CHECK (source_kind IN ('repo', 'index'));
  END IF;
END $$;

ALTER TABLE feed_sources
  ADD COLUMN IF NOT EXISTS last_etag text,
  ADD COLUMN IF NOT EXISTS poll_interval_seconds integer NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS diagnostics_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS subscribed_entries_json jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 3. catalog_items 확장 (읽기 전용 진단 출처)
ALTER TABLE catalog_items
  ADD COLUMN IF NOT EXISTS source_commit_sha text,
  ADD COLUMN IF NOT EXISTS source_last_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_diagnostics_json jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 4. app_installations 확장 (팀 기본 사이드바 노출·순서)
ALTER TABLE app_installations
  ADD COLUMN IF NOT EXISTS sidebar_visible boolean NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sidebar_order integer NOT NULL DEFAULT 100;

-- 5. user_plugin_sidebar_prefs 신규 테이블 (개인별 숨김·순서 덮어쓰기, NULL은 팀 기본값 따름)
CREATE TABLE IF NOT EXISTS user_plugin_sidebar_prefs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  hidden boolean,
  position integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, catalog_item_id)
);

CREATE INDEX IF NOT EXISTS idx_user_plugin_sidebar_prefs_item
  ON user_plugin_sidebar_prefs (catalog_item_id);
