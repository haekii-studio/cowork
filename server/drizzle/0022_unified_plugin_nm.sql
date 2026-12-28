-- ADR-0014: 통합 플러그인 카탈로그 메타데이터 확장 및 에이전트 N:M 연결(SSOT) 확장

-- 1. catalog_items 플러그인 분류 · 추천 · 컨텍스트 토큰 추정치 컬럼 추가
ALTER TABLE catalog_items
  ADD COLUMN IF NOT EXISTS plugin_category text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS context_token_estimate integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'catalog_items'::regclass
      AND conname = 'catalog_items_plugin_category_check'
  ) THEN
    ALTER TABLE catalog_items
      ADD CONSTRAINT catalog_items_plugin_category_check
      CHECK (plugin_category IN ('dev', 'collab', 'general'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_catalog_items_plugin_category
  ON catalog_items (plugin_category, is_featured)
  WHERE deleted_at IS NULL;

-- 기존 행에 대한 멱등 기본 분류 백필 (이미 지정된 분류는 보존)
UPDATE catalog_items
SET plugin_category = 'dev'
WHERE item_type IN ('skill', 'guide', 'mcp')
  AND plugin_category = 'general';

UPDATE catalog_items
SET plugin_category = 'collab'
WHERE item_type = 'app'
  AND plugin_category = 'general';

-- 2. assistant_equipments 단일 원본(SSOT) 확장: 5종 item_type · permission_mode · updated_at
DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'assistant_equipments'::regclass
      AND c.contype = 'c'
      AND a.attname = 'item_type'
  LOOP
    EXECUTE format('ALTER TABLE assistant_equipments DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE assistant_equipments
  ADD CONSTRAINT assistant_equipments_item_type_check
  CHECK (item_type IN ('skill', 'mcp', 'app', 'guide', 'bundle'));

ALTER TABLE assistant_equipments
  ADD COLUMN IF NOT EXISTS permission_mode text NOT NULL DEFAULT 'ask_write',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'assistant_equipments'::regclass
      AND conname = 'assistant_equipments_permission_mode_check'
  ) THEN
    ALTER TABLE assistant_equipments
      ADD CONSTRAINT assistant_equipments_permission_mode_check
      CHECK (permission_mode IN ('read_only', 'ask_write', 'auto_allow'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_assistant_equipments_canonical_key
  ON assistant_equipments (canonical_key);
