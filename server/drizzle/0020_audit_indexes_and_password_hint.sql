-- ============================================================================
-- Wave 1 감사 보강: 기본 개인 에이전트 유일성 · pg_trgm 제목 인덱스 · SMTP 비밀번호 힌트
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. 사용자당 활성 기본 개인 에이전트(scope='personal', is_default=true) 중복 해소 후 부분 유니크 인덱스 생성
--    데이터 삭제 없이 가장 오래된 기본 에이전트 1개만 유지하고 나머지는 is_default=false로 해제합니다.
WITH ranked_defaults AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY owner_user_id
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM assistant_profiles
  WHERE scope = 'personal'
    AND is_default = true
    AND deleted_at IS NULL
)
UPDATE assistant_profiles
  SET is_default = false
  WHERE id IN (SELECT id FROM ranked_defaults WHERE rn > 1);

CREATE UNIQUE INDEX IF NOT EXISTS uq_assistant_profiles_default_personal
  ON assistant_profiles (owner_user_id)
  WHERE scope = 'personal'
    AND is_default = true
    AND deleted_at IS NULL;

-- 2. 검색 성능 보강을 위한 pg_trgm GIN 인덱스 (기존 chat_messages 본문 인덱스는 멱등 보장)
CREATE INDEX IF NOT EXISTS idx_chat_messages_body_trgm
  ON chat_messages USING gin (body_text gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ontology_entities_title_trgm
  ON ontology_entities USING gin (title gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_catalog_items_title_trgm
  ON catalog_items USING gin (title gin_trgm_ops)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_feed_posts_title_trgm
  ON feed_posts USING gin (title gin_trgm_ops)
  WHERE deleted_at IS NULL;

-- 3. 조회 시 매번 AES 복호화하지 않도록 마스킹된 SMTP 비밀번호 힌트 저장 컬럼 추가
ALTER TABLE workspace_smtp_settings
  ADD COLUMN IF NOT EXISTS password_hint text NOT NULL DEFAULT '';
