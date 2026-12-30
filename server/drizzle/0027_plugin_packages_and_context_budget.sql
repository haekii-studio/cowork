-- ADR-0017: 단일 패키지 플러그인 모델(plugin_skills · plugin_skill_files · plugin_mcp_servers) 및 멱등 백필
-- 기적용 마이그레이션(0001..0025) 및 구 테이블(catalog_bundle_members 등)은 전환 기간 읽기 호환을 위해 보존합니다.

-- ============================================================================
-- 1. 신규 테이블 3종 및 인덱스
-- ============================================================================

CREATE TABLE IF NOT EXISTS plugin_skills (
  id uuid PRIMARY KEY,
  plugin_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  slug text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  runtime text NOT NULL DEFAULT 'universal' CHECK (runtime IN ('workspace', 'assistant', 'universal')),
  delivery_hint text NOT NULL DEFAULT 'skill' CHECK (delivery_hint IN ('skill', 'agents_routed')),
  content_body text NOT NULL,
  content_hash text NOT NULL,
  description_token_estimate integer NOT NULL DEFAULT 0,
  body_token_estimate integer NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_plugin_skills_item_slug
  ON plugin_skills (plugin_item_id, slug);

CREATE INDEX IF NOT EXISTS idx_plugin_skills_item_sort
  ON plugin_skills (plugin_item_id, sort_order, slug);

CREATE TABLE IF NOT EXISTS plugin_skill_files (
  id uuid PRIMARY KEY,
  plugin_skill_id uuid NOT NULL REFERENCES plugin_skills(id) ON DELETE CASCADE,
  rel_path text NOT NULL,
  content text NOT NULL DEFAULT '',
  content_hash text NOT NULL,
  blob_sha256 text,
  mime_type text NOT NULL DEFAULT 'text/markdown; charset=utf-8',
  size_bytes integer NOT NULL DEFAULT 0,
  is_binary boolean NOT NULL DEFAULT false,
  executable boolean NOT NULL DEFAULT false,
  line_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_plugin_skill_files_skill_path
  ON plugin_skill_files (plugin_skill_id, rel_path);

CREATE INDEX IF NOT EXISTS idx_plugin_skill_files_blob
  ON plugin_skill_files (blob_sha256)
  WHERE blob_sha256 IS NOT NULL;

CREATE TABLE IF NOT EXISTS plugin_mcp_servers (
  id uuid PRIMARY KEY,
  plugin_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  server_key text NOT NULL DEFAULT 'default',
  title text NOT NULL,
  transport text NOT NULL DEFAULT 'http' CHECK (transport IN ('http', 'sse')),
  mcp_url text NOT NULL,
  headers_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  cached_tool_count integer NOT NULL DEFAULT 0,
  cached_tools_token_estimate integer NOT NULL DEFAULT 0,
  cached_tools_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  tools_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_plugin_mcp_servers_item_key
  ON plugin_mcp_servers (plugin_item_id, server_key);

-- ============================================================================
-- 2. 백필 1: 활성 bundle 구성품 -> plugin_skills / plugin_skill_files
-- ============================================================================

INSERT INTO plugin_skills (
  id,
  plugin_item_id,
  slug,
  title,
  description,
  runtime,
  delivery_hint,
  content_body,
  content_hash,
  description_token_estimate,
  body_token_estimate,
  sort_order,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid(),
  cbm.bundle_item_id,
  member.slug,
  member.title,
  COALESCE(member.description, ''),
  member.runtime,
  CASE WHEN member.item_type = 'guide' THEN 'agents_routed' ELSE 'skill' END,
  COALESCE(member.content_body, ''),
  COALESCE(
    NULLIF(member.content_hash, ''),
    encode(sha256(convert_to(COALESCE(member.content_body, ''), 'UTF8')), 'hex')
  ),
  CASE
    WHEN btrim(COALESCE('- ' || member.slug || ' (' || member.title || '): ' || COALESCE(member.description, ''), '')) = '' THEN 0
    ELSE GREATEST(
      1,
      ceil(
        length(regexp_replace('- ' || member.slug || ' (' || member.title || '): ' || COALESCE(member.description, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g')) / 1.5
        + (length('- ' || member.slug || ' (' || member.title || '): ' || COALESCE(member.description, ''))
           - length(regexp_replace('- ' || member.slug || ' (' || member.title || '): ' || COALESCE(member.description, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g'))) / 4.0
      )::integer
    )
  END,
  CASE
    WHEN btrim(COALESCE(member.content_body, '')) = '' THEN 0
    ELSE GREATEST(
      1,
      ceil(
        length(regexp_replace(COALESCE(member.content_body, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g')) / 1.5
        + (length(COALESCE(member.content_body, ''))
           - length(regexp_replace(COALESCE(member.content_body, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g'))) / 4.0
      )::integer
    )
  END,
  (ROW_NUMBER() OVER (
    PARTITION BY cbm.bundle_item_id
    ORDER BY CASE WHEN member.item_type = 'guide' THEN 0 ELSE 1 END, member.slug
  ) - 1)::integer,
  member.created_at,
  member.updated_at
FROM catalog_bundle_members cbm
INNER JOIN catalog_items parent
  ON parent.id = cbm.bundle_item_id
 AND parent.item_type = 'bundle'
 AND parent.deleted_at IS NULL
INNER JOIN catalog_items member
  ON member.id = cbm.member_item_id
 AND member.deleted_at IS NULL
WHERE (
  member.item_type IN ('skill', 'guide')
  OR NULLIF(btrim(COALESCE(member.content_body, '')), '') IS NOT NULL
  OR EXISTS (
    SELECT 1 FROM catalog_skill_files csf WHERE csf.catalog_item_id = member.id
  )
)
ON CONFLICT (plugin_item_id, slug) DO NOTHING;

INSERT INTO plugin_skill_files (
  id,
  plugin_skill_id,
  rel_path,
  content,
  content_hash,
  blob_sha256,
  mime_type,
  size_bytes,
  is_binary,
  executable,
  line_count,
  updated_at
)
SELECT
  gen_random_uuid(),
  ps.id,
  csf.rel_path,
  csf.content,
  csf.content_hash,
  csf.blob_sha256,
  csf.mime_type,
  csf.size_bytes,
  csf.is_binary,
  csf.executable,
  csf.line_count,
  csf.updated_at
FROM catalog_bundle_members cbm
INNER JOIN catalog_items parent
  ON parent.id = cbm.bundle_item_id
 AND parent.item_type = 'bundle'
 AND parent.deleted_at IS NULL
INNER JOIN catalog_items member
  ON member.id = cbm.member_item_id
 AND member.deleted_at IS NULL
INNER JOIN plugin_skills ps
  ON ps.plugin_item_id = cbm.bundle_item_id
 AND ps.slug = member.slug
INNER JOIN catalog_skill_files csf
  ON csf.catalog_item_id = member.id
ON CONFLICT (plugin_skill_id, rel_path) DO NOTHING;

-- ============================================================================
-- 3. 백필 2: 단독 app / skill / guide -> plugin_skills / plugin_skill_files
-- 본문과 첨부 파일이 모두 없는 화면 전용 app은 제외해 agentConnectable=false를 유지합니다.
-- ============================================================================

INSERT INTO plugin_skills (
  id,
  plugin_item_id,
  slug,
  title,
  description,
  runtime,
  delivery_hint,
  content_body,
  content_hash,
  description_token_estimate,
  body_token_estimate,
  sort_order,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid(),
  ci.id,
  ci.slug,
  ci.title,
  COALESCE(ci.description, ''),
  ci.runtime,
  CASE WHEN ci.item_type = 'guide' THEN 'agents_routed' ELSE 'skill' END,
  COALESCE(ci.content_body, ''),
  COALESCE(
    NULLIF(ci.content_hash, ''),
    encode(sha256(convert_to(COALESCE(ci.content_body, ''), 'UTF8')), 'hex')
  ),
  CASE
    WHEN btrim(COALESCE('- ' || ci.slug || ' (' || ci.title || '): ' || COALESCE(ci.description, ''), '')) = '' THEN 0
    ELSE GREATEST(
      1,
      ceil(
        length(regexp_replace('- ' || ci.slug || ' (' || ci.title || '): ' || COALESCE(ci.description, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g')) / 1.5
        + (length('- ' || ci.slug || ' (' || ci.title || '): ' || COALESCE(ci.description, ''))
           - length(regexp_replace('- ' || ci.slug || ' (' || ci.title || '): ' || COALESCE(ci.description, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g'))) / 4.0
      )::integer
    )
  END,
  CASE
    WHEN btrim(COALESCE(ci.content_body, '')) = '' THEN 0
    ELSE GREATEST(
      1,
      ceil(
        length(regexp_replace(COALESCE(ci.content_body, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g')) / 1.5
        + (length(COALESCE(ci.content_body, ''))
           - length(regexp_replace(COALESCE(ci.content_body, ''), '[^가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ヶ]', '', 'g'))) / 4.0
      )::integer
    )
  END,
  0,
  ci.created_at,
  ci.updated_at
FROM catalog_items ci
WHERE ci.deleted_at IS NULL
  AND ci.item_type IN ('app', 'skill', 'guide')
  AND (
    NULLIF(btrim(COALESCE(ci.content_body, '')), '') IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM catalog_skill_files csf WHERE csf.catalog_item_id = ci.id
    )
  )
ON CONFLICT (plugin_item_id, slug) DO NOTHING;

INSERT INTO plugin_skill_files (
  id,
  plugin_skill_id,
  rel_path,
  content,
  content_hash,
  blob_sha256,
  mime_type,
  size_bytes,
  is_binary,
  executable,
  line_count,
  updated_at
)
SELECT
  gen_random_uuid(),
  ps.id,
  csf.rel_path,
  csf.content,
  csf.content_hash,
  csf.blob_sha256,
  csf.mime_type,
  csf.size_bytes,
  csf.is_binary,
  csf.executable,
  csf.line_count,
  csf.updated_at
FROM catalog_items ci
INNER JOIN plugin_skills ps
  ON ps.plugin_item_id = ci.id
 AND ps.slug = ci.slug
INNER JOIN catalog_skill_files csf
  ON csf.catalog_item_id = ci.id
WHERE ci.deleted_at IS NULL
  AND ci.item_type IN ('app', 'skill', 'guide')
ON CONFLICT (plugin_skill_id, rel_path) DO NOTHING;

-- ============================================================================
-- 4. 백필 3: app_manifests.mcp_url 및 원격 http/sse mcp 항목 -> plugin_mcp_servers
-- ============================================================================

INSERT INTO plugin_mcp_servers (
  id,
  plugin_item_id,
  server_key,
  title,
  transport,
  mcp_url,
  headers_json,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid(),
  ci.id,
  'default',
  ci.title,
  CASE WHEN lower(COALESCE(ci.spec->>'transport', '')) = 'sse' THEN 'sse' ELSE 'http' END,
  btrim(am.mcp_url),
  CASE WHEN jsonb_typeof(ci.spec->'headers') = 'object' THEN ci.spec->'headers' ELSE '{}'::jsonb END,
  ci.created_at,
  ci.updated_at
FROM catalog_items ci
INNER JOIN app_manifests am
  ON am.catalog_item_id = ci.id
WHERE ci.deleted_at IS NULL
  AND ci.item_type = 'app'
  AND NULLIF(btrim(COALESCE(am.mcp_url, '')), '') IS NOT NULL
ON CONFLICT (plugin_item_id, server_key) DO NOTHING;

INSERT INTO plugin_mcp_servers (
  id,
  plugin_item_id,
  server_key,
  title,
  transport,
  mcp_url,
  headers_json,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid(),
  ci.id,
  'default',
  ci.title,
  CASE WHEN lower(COALESCE(ci.spec->>'transport', '')) = 'sse' THEN 'sse' ELSE 'http' END,
  btrim(ci.spec->>'url'),
  CASE WHEN jsonb_typeof(ci.spec->'headers') = 'object' THEN ci.spec->'headers' ELSE '{}'::jsonb END,
  ci.created_at,
  ci.updated_at
FROM catalog_items ci
WHERE ci.deleted_at IS NULL
  AND ci.item_type = 'mcp'
  AND NULLIF(btrim(COALESCE(ci.spec->>'url', '')), '') IS NOT NULL
  AND lower(COALESCE(ci.spec->>'transport', 'http')) IN ('http', 'sse')
ON CONFLICT (plugin_item_id, server_key) DO NOTHING;
