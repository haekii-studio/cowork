-- ============================================================================
-- Haekii UI 통합 플러그인 병합 스크립트 (운영 DB 수동 실행용 · 자동 마이그레이션 아님)
-- ============================================================================
-- 목적:
--   운영 DB에 중복 등록된 아래 2개 항목을 1개의 통합 app 플러그인('app.haekiiui')으로 병합합니다.
--   - 유지(대상): app.haekiiui (launch_url = https://ui.haekii.org/, mcp_url = NULL)
--   - 흡수(원본): skill.haekii-ui (version = 0.14.4, SKILL.md, references/* 5건, 안녕봇 read_only 바인딩)
--
-- 안전 보장:
--   1. 단일 트랜잭션(BEGIN ... COMMIT)으로 감싸 중간 오류 시 전체 롤백됩니다.
--   2. 멱등(idempotent) 설계: 이미 병합(skill.haekii-ui 소프트 삭제 완료)된 DB에 재실행해도 안전하게 건너뜁니다.
--   3. schema.ts 기준 catalog_items.id를 참조하는 모든 FK 테이블 및 canonical_key 참조 테이블을 빠짐없이 이관합니다.
--      - catalog_skill_files (references/* 파일)
--      - catalog_entity_refs
--      - catalog_bundle_members (bundle_item_id, member_item_id)
--      - catalog_item_revisions
--      - project_context_bindings
--      - catalog_proposals
--      - app_manifests (capabilities에 'skill' 추가, launch_url 유지)
--      - app_installations (org/personal 고유 인덱스 충돌 회피)
--      - user_app_favorites (PK 충돌 회피)
--      - assistant_equipments (canonical_key/item_type 이관, 안녕봇 read_only 보존)
--      - assistant_profiles.disabled_equipment_keys (배열 치환 및 중복 제거)
--   4. 원본 skill.haekii-ui 행은 물리 삭제하지 않고 deleted_at = NOW()로 소프트 삭제해 감사 추적 및 롤백을 보장합니다.
--
-- 드라이런(사전 검증) 방법:
--   1) 먼저 운영 DB 백업을 확보하세요 (pg_dump 등).
--   2) 파일 맨 아래 COMMIT; 대신 ROLLBACK; 으로 바꿔 psql -v ON_ERROR_STOP=1 -f merge-haekii-ui-plugin.sql 실행해
--      NOTICE 로그와 사후 검증 SELECT 결과를 확인합니다.
--   3) 이상이 없으면 COMMIT; 으로 되돌려 본 실행하세요.
--
-- 롤백 가이드(본 실행 직후 되돌릴 경우):
--   실행 전 기록한 app.haekiiui / skill.haekii-ui 행 백업 또는 pg_dump 스냅샷으로 복원하거나,
--   skill.haekii-ui의 deleted_at을 NULL로 되돌리고 assistant_equipments 및 이관된 catalog_skill_files를 역이관하세요.
-- ============================================================================

BEGIN;

-- 사전 상태 점검
SELECT
  id,
  item_type,
  slug,
  canonical_key,
  version,
  (content_body IS NOT NULL AND length(trim(content_body)) > 0) AS has_skill_body,
  (SELECT count(*) FROM catalog_skill_files f WHERE f.catalog_item_id = c.id) AS skill_file_count,
  deleted_at
FROM catalog_items c
WHERE canonical_key IN ('app.haekiiui', 'skill.haekii-ui')
ORDER BY canonical_key;

DO $$
DECLARE
  v_app_id uuid;
  v_skill_id uuid;
  v_app_key constant text := 'app.haekiiui';
  v_skill_key constant text := 'skill.haekii-ui';
  v_skill_rec record;
  v_app_rec record;
  v_merged_caps text[];
  v_moved_files integer := 0;
  v_moved_refs integer := 0;
  v_moved_revs integer := 0;
  v_moved_bindings integer := 0;
  v_moved_proposals integer := 0;
  v_moved_installs integer := 0;
  v_moved_favs integer := 0;
  v_moved_equipments integer := 0;
  v_updated_disabled integer := 0;
BEGIN
  -- 1. 대상(app.haekiiui)과 원본(skill.haekii-ui) 활성 행 확인
  SELECT * INTO v_app_rec
  FROM catalog_items
  WHERE canonical_key = v_app_key
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '대상 통합 플러그인(%) 활성 행을 찾을 수 없습니다. 병합을 중단합니다.', v_app_key;
  END IF;
  v_app_id := v_app_rec.id;

  SELECT * INTO v_skill_rec
  FROM catalog_items
  WHERE canonical_key = v_skill_key
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE NOTICE '원본 스킬(%) 활성 행이 없어 이미 병합된 상태로 간주하고 작업을 건너뜁니다.', v_skill_key;
    RETURN;
  END IF;
  v_skill_id := v_skill_rec.id;

  -- 2. app_manifests 행 존재 보장 및 capabilities에 'skill' 추가 (launch_url 보존)
  SELECT ARRAY(
    SELECT DISTINCT cap
    FROM unnest(
      COALESCE(
        (SELECT m.capabilities FROM app_manifests m WHERE m.catalog_item_id = v_app_id),
        ARRAY['ui']::text[]
      ) || ARRAY['ui', 'skill']::text[]
    ) AS cap
    ORDER BY cap
  ) INTO v_merged_caps;

  IF NOT EXISTS (SELECT 1 FROM app_manifests WHERE catalog_item_id = v_app_id) THEN
    RAISE EXCEPTION 'app.haekiiui의 app_manifests 행이 존재하지 않습니다. 병합을 중단합니다.';
  END IF;

  UPDATE app_manifests
  SET
    capabilities = v_merged_caps,
    updated_at = NOW()
  WHERE catalog_item_id = v_app_id;

  -- 3. catalog_items 메타데이터·버전(0.14.4 등)·SKILL.md(content_body) 통합
  UPDATE catalog_items
  SET
    version = COALESCE(NULLIF(trim(v_skill_rec.version), ''), version),
    content_body = CASE
      WHEN v_skill_rec.content_body IS NOT NULL AND length(trim(v_skill_rec.content_body)) > 0
        THEN v_skill_rec.content_body
      ELSE content_body
    END,
    content_hash = COALESCE(v_skill_rec.content_hash, content_hash),
    context_token_estimate = COALESCE(
      v_skill_rec.context_token_estimate,
      CASE
        WHEN v_skill_rec.content_body IS NOT NULL AND length(trim(v_skill_rec.content_body)) > 0
          THEN GREATEST(1, ceil(length(v_skill_rec.content_body)::numeric / 4.0)::integer)
        ELSE context_token_estimate
      END
    ),
    source_repo_id = COALESCE(source_repo_id, v_skill_rec.source_repo_id),
    source_path = COALESCE(source_path, v_skill_rec.source_path),
    homepage_url = COALESCE(homepage_url, v_skill_rec.homepage_url),
    tags = ARRAY(
      SELECT DISTINCT t
      FROM unnest(COALESCE(tags, '{}'::text[]) || COALESCE(v_skill_rec.tags, '{}'::text[])) AS t
      WHERE t IS NOT NULL AND length(trim(t)) > 0
      ORDER BY t
    ),
    spec = jsonb_set(
      COALESCE(spec, '{}'::jsonb),
      '{capabilities}',
      to_jsonb(v_merged_caps),
      true
    ),
    updated_at = NOW()
  WHERE id = v_app_id;

  -- 4. catalog_skill_files 이관 (references/* 5건 등, 동일 rel_path 충돌 시 기존 대상 유지)
  WITH moved AS (
    UPDATE catalog_skill_files f
    SET catalog_item_id = v_app_id, updated_at = NOW()
    WHERE f.catalog_item_id = v_skill_id
      AND NOT EXISTS (
        SELECT 1
        FROM catalog_skill_files existing
        WHERE existing.catalog_item_id = v_app_id
          AND existing.rel_path = f.rel_path
      )
    RETURNING f.id
  )
  SELECT count(*) INTO v_moved_files FROM moved;

  -- 5. catalog_entity_refs 이관
  WITH moved AS (
    UPDATE catalog_entity_refs r
    SET catalog_item_id = v_app_id
    WHERE r.catalog_item_id = v_skill_id
      AND NOT EXISTS (
        SELECT 1
        FROM catalog_entity_refs existing
        WHERE existing.catalog_item_id = v_app_id
          AND existing.target_entity_key = r.target_entity_key
          AND existing.ref_field = r.ref_field
      )
    RETURNING r.id
  )
  SELECT count(*) INTO v_moved_refs FROM moved;

  -- 6. catalog_bundle_members 이관 (bundle_item_id / member_item_id 양방향 중복·자기참조 회피)
  INSERT INTO catalog_bundle_members (bundle_item_id, member_item_id)
  SELECT bm.bundle_item_id, v_app_id
  FROM catalog_bundle_members bm
  WHERE bm.member_item_id = v_skill_id
    AND bm.bundle_item_id <> v_app_id
  ON CONFLICT DO NOTHING;
  DELETE FROM catalog_bundle_members WHERE member_item_id = v_skill_id;

  INSERT INTO catalog_bundle_members (bundle_item_id, member_item_id)
  SELECT v_app_id, bm.member_item_id
  FROM catalog_bundle_members bm
  WHERE bm.bundle_item_id = v_skill_id
    AND bm.member_item_id <> v_app_id
  ON CONFLICT DO NOTHING;
  DELETE FROM catalog_bundle_members WHERE bundle_item_id = v_skill_id;

  -- 7. catalog_item_revisions 이관 (동일 version 충돌 회피)
  WITH moved AS (
    UPDATE catalog_item_revisions rev
    SET catalog_item_id = v_app_id
    WHERE rev.catalog_item_id = v_skill_id
      AND NOT EXISTS (
        SELECT 1
        FROM catalog_item_revisions existing
        WHERE existing.catalog_item_id = v_app_id
          AND existing.version = rev.version
      )
    RETURNING rev.id
  )
  SELECT count(*) INTO v_moved_revs FROM moved;

  -- 8. project_context_bindings 이관 (project_id, catalog_item_id 고유성 유지)
  WITH moved AS (
    UPDATE project_context_bindings pcb
    SET catalog_item_id = v_app_id, updated_at = NOW()
    WHERE pcb.catalog_item_id = v_skill_id
      AND NOT EXISTS (
        SELECT 1
        FROM project_context_bindings existing
        WHERE existing.project_id = pcb.project_id
          AND existing.catalog_item_id = v_app_id
      )
    RETURNING pcb.id
  )
  SELECT count(*) INTO v_moved_bindings FROM moved;

  -- 9. catalog_proposals 이관
  WITH moved AS (
    UPDATE catalog_proposals
    SET target_item_id = v_app_id
    WHERE target_item_id = v_skill_id
    RETURNING id
  )
  SELECT count(*) INTO v_moved_proposals FROM moved;

  -- 10. app_installations 이관 (org 단일 설치 / personal 사용자별 고유 인덱스 충돌 회피)
  WITH moved_org AS (
    UPDATE app_installations i
    SET catalog_item_id = v_app_id
    WHERE i.catalog_item_id = v_skill_id
      AND i.scope = 'org'
      AND NOT EXISTS (
        SELECT 1 FROM app_installations existing
        WHERE existing.catalog_item_id = v_app_id AND existing.scope = 'org'
      )
    RETURNING i.id
  ),
  moved_personal AS (
    UPDATE app_installations i
    SET catalog_item_id = v_app_id
    WHERE i.catalog_item_id = v_skill_id
      AND i.scope = 'personal'
      AND NOT EXISTS (
        SELECT 1 FROM app_installations existing
        WHERE existing.catalog_item_id = v_app_id
          AND existing.scope = 'personal'
          AND existing.user_id = i.user_id
      )
    RETURNING i.id
  )
  SELECT (SELECT count(*) FROM moved_org) + (SELECT count(*) FROM moved_personal)
  INTO v_moved_installs;

  -- 11. user_app_favorites 이관 (PK 충돌 회피)
  WITH moved AS (
    UPDATE user_app_favorites fav
    SET catalog_item_id = v_app_id
    WHERE fav.catalog_item_id = v_skill_id
      AND NOT EXISTS (
        SELECT 1 FROM user_app_favorites existing
        WHERE existing.user_id = fav.user_id
          AND existing.catalog_item_id = v_app_id
      )
    RETURNING fav.user_id
  )
  SELECT count(*) INTO v_moved_favs FROM moved;

  -- 12. assistant_equipments 이관 (안녕봇 read_only 바인딩 등 보존)
  -- 동일 에이전트에 app.haekiiui가 이미 있으면 skill.haekii-ui의 permission_mode/enabled를 안전하게 병합하고 중복 행을 삭제합니다.
  WITH conflicts AS (
    SELECT src.profile_id, src.enabled AS src_enabled, src.permission_mode AS src_mode
    FROM assistant_equipments src
    JOIN assistant_equipments dst
      ON dst.profile_id = src.profile_id
     AND dst.canonical_key = v_app_key
    WHERE src.canonical_key = v_skill_key
  )
  UPDATE assistant_equipments dst
  SET
    permission_mode = CASE
      WHEN dst.permission_mode = 'read_only' OR c.src_mode = 'read_only' THEN 'read_only'
      ELSE dst.permission_mode
    END,
    enabled = dst.enabled OR c.src_enabled,
    updated_at = NOW()
  FROM conflicts c
  WHERE dst.profile_id = c.profile_id
    AND dst.canonical_key = v_app_key;

  DELETE FROM assistant_equipments src
  WHERE src.canonical_key = v_skill_key
    AND EXISTS (
      SELECT 1 FROM assistant_equipments dst
      WHERE dst.profile_id = src.profile_id
        AND dst.canonical_key = v_app_key
    );

  WITH moved AS (
    UPDATE assistant_equipments
    SET
      canonical_key = v_app_key,
      item_type = 'app',
      updated_at = NOW()
    WHERE canonical_key = v_skill_key
    RETURNING id
  )
  SELECT count(*) INTO v_moved_equipments FROM moved;

  -- 13. assistant_profiles.disabled_equipment_keys 내 키 치환(중복 제거)
  WITH updated AS (
    UPDATE assistant_profiles p
    SET
      disabled_equipment_keys = ARRAY(
        SELECT DISTINCT
          CASE WHEN k = v_skill_key THEN v_app_key ELSE k END
        FROM unnest(p.disabled_equipment_keys) AS k
      ),
      updated_at = NOW()
    WHERE v_skill_key = ANY(p.disabled_equipment_keys)
    RETURNING p.id
  )
  SELECT count(*) INTO v_updated_disabled FROM updated;

  -- 14. 중복 원본 skill.haekii-ui 소프트 삭제 (감사·롤백 보존)
  UPDATE catalog_items
  SET deleted_at = NOW(), updated_at = NOW()
  WHERE id = v_skill_id;

  RAISE NOTICE
    '병합 완료: app.haekiiui(%) <- skill.haekii-ui(%) | caps=% | files=% refs=% revs=% bindings=% proposals=% installs=% favs=% equipments=% disabled_profiles=%',
    v_app_id,
    v_skill_id,
    v_merged_caps,
    v_moved_files,
    v_moved_refs,
    v_moved_revs,
    v_moved_bindings,
    v_moved_proposals,
    v_moved_installs,
    v_moved_favs,
    v_moved_equipments,
    v_updated_disabled;
END $$;

-- 사후 상태 점검
SELECT
  c.id,
  c.item_type,
  c.canonical_key,
  c.version,
  m.launch_url,
  m.mcp_url,
  m.capabilities,
  (c.content_body IS NOT NULL AND length(trim(c.content_body)) > 0) AS has_skill_body,
  (SELECT count(*) FROM catalog_skill_files f WHERE f.catalog_item_id = c.id) AS skill_file_count,
  c.deleted_at
FROM catalog_items c
LEFT JOIN app_manifests m ON m.catalog_item_id = c.id
WHERE c.canonical_key IN ('app.haekiiui', 'skill.haekii-ui')
ORDER BY c.canonical_key;

SELECT
  p.name AS agent_name,
  e.canonical_key,
  e.item_type,
  e.permission_mode,
  e.enabled
FROM assistant_equipments e
JOIN assistant_profiles p ON p.id = e.profile_id
WHERE e.canonical_key IN ('app.haekiiui', 'skill.haekii-ui')
ORDER BY p.name, e.canonical_key;

-- 드라이런 시 아래 COMMIT; 을 ROLLBACK; 으로 변경해 실행하세요.
COMMIT;
