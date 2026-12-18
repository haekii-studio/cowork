-- 스킬 실행 환경(runtime) 분리 및 CAS 블롭 스토리지 메타 확장 (ADR-0005)

-- 1. 카탈로그 실행 환경(runtime): workspace(코딩 에이전트) | assistant(웹 AI 비서) | universal(공통)
ALTER TABLE catalog_items
  ADD COLUMN IF NOT EXISTS runtime text NOT NULL DEFAULT 'universal';

ALTER TABLE catalog_items
  DROP CONSTRAINT IF EXISTS catalog_items_runtime_check;

ALTER TABLE catalog_items
  ADD CONSTRAINT catalog_items_runtime_check
  CHECK (runtime IN ('workspace', 'assistant', 'universal'));

CREATE INDEX IF NOT EXISTS idx_catalog_items_runtime
  ON catalog_items (runtime)
  WHERE deleted_at IS NULL;

-- 기존 항목 자동 백필: 가이드·번들 및 개발자 코딩 에이전트 전용 스킬은 workspace로 분류
UPDATE catalog_items
SET runtime = 'workspace'
WHERE runtime = 'universal'
  AND (
    item_type IN ('guide', 'bundle')
    OR (
      item_type = 'skill'
      AND (
        audience = 'dev'
        OR slug IN (
          'backend-engineering',
          'frontend-engineering',
          'agent-context',
          'lean-sdlc',
          'issue-management',
          'vibe',
          'haekii-ui',
          'sample-repo-check'
        )
      )
    )
  );

-- 2. 스킬 첨부 파일 CAS 블롭 메타데이터 컬럼 확장 (기존 행은 blob_sha256 IS NULL → 레거시 content 자동 폴백)
ALTER TABLE catalog_skill_files
  ADD COLUMN IF NOT EXISTS blob_sha256 text,
  ADD COLUMN IF NOT EXISTS mime_type text NOT NULL DEFAULT 'text/markdown; charset=utf-8',
  ADD COLUMN IF NOT EXISTS size_bytes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_binary boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS executable boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_catalog_skill_files_blob
  ON catalog_skill_files (blob_sha256)
  WHERE blob_sha256 IS NOT NULL;
