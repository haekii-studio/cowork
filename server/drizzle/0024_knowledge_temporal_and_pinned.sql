-- ADR-0016 §2.10: 지식베이스(ontology_entities) 경량 시간축 및 핵심 요약 핀 컬럼 추가 (멱등)

ALTER TABLE ontology_entities
  ADD COLUMN IF NOT EXISTS valid_from timestamptz,
  ADD COLUMN IF NOT EXISTS valid_to timestamptz,
  ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_ontology_entities_valid_range'
      AND conrelid = 'ontology_entities'::regclass
  ) THEN
    ALTER TABLE ontology_entities
      ADD CONSTRAINT chk_ontology_entities_valid_range
      CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from);
  END IF;
END $$;

-- 기준 시각(asOf) 기반 유효·예정·과거 기록 조회 성능용 부분 인덱스
CREATE INDEX IF NOT EXISTS idx_ontology_entities_validity
  ON ontology_entities (valid_from, valid_to)
  WHERE deleted_at IS NULL;

-- 상시 주입용 핵심(pinned) 항목 조회 부분 인덱스
CREATE INDEX IF NOT EXISTS idx_ontology_entities_pinned
  ON ontology_entities (pinned, domain_group)
  WHERE deleted_at IS NULL AND pinned = true;
