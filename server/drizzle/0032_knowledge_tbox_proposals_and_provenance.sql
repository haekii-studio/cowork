-- ADR-0024: 지식베이스 동적 TBox 스키마, 원본 비파괴 변경 제안 큐(kb_proposals), 출처 추적(source_channel) (멱등)

-- 1. TBox 엔티티 유형 사전
CREATE TABLE IF NOT EXISTS kb_entity_types (
  slug text PRIMARY KEY,
  namespace text NOT NULL,
  label text NOT NULL,
  key_prefix text NOT NULL,
  icon text NOT NULL DEFAULT 'solar:document-text-linear',
  description text NOT NULL DEFAULT '',
  is_core boolean NOT NULL DEFAULT false,
  required_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  optional_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_template jsonb NOT NULL DEFAULT '{}'::jsonb,
  invariant_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. TBox 1급 관계 사전
CREATE TABLE IF NOT EXISTS kb_relation_types (
  key text PRIMARY KEY,
  label text NOT NULL,
  inverse_label text NOT NULL,
  from_types jsonb NOT NULL DEFAULT '[]'::jsonb,
  to_types jsonb NOT NULL DEFAULT '[]'::jsonb,
  description text NOT NULL DEFAULT '',
  is_core boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. TBox 점검·불변식 규칙
CREATE TABLE IF NOT EXISTS kb_constraints (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  label text NOT NULL,
  target_type text NOT NULL,
  rule_kind text NOT NULL CHECK (
    rule_kind IN ('no_raw_secret', 'required_relation', 'required_field', 'orphan_warning', 'expiring_soon')
  ),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_locked boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. 원본 비파괴 변경 제안 큐
CREATE TABLE IF NOT EXISTS kb_proposals (
  id uuid PRIMARY KEY,
  entity_key text NOT NULL,
  domain_group text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('create', 'update', 'supersede')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  before_snapshot jsonb,
  after_patch jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL DEFAULT '',
  source_channel text NOT NULL DEFAULT 'web' CHECK (
    source_channel IN ('web', 'mcp', 'assistant', 'system')
  ),
  proposed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kb_proposals_status_created
  ON kb_proposals (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_kb_proposals_entity_status
  ON kb_proposals (entity_key, status);

-- 5. ontology_entities · ontology_revisions 출처 경로 컬럼 추가
ALTER TABLE ontology_entities
  ADD COLUMN IF NOT EXISTS source_channel text NOT NULL DEFAULT 'web';

ALTER TABLE ontology_revisions
  ADD COLUMN IF NOT EXISTS source_channel text NOT NULL DEFAULT 'web';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_ontology_entities_source_channel'
      AND conrelid = 'ontology_entities'::regclass
  ) THEN
    ALTER TABLE ontology_entities
      ADD CONSTRAINT chk_ontology_entities_source_channel
      CHECK (source_channel IN ('web', 'mcp', 'assistant', 'system'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_ontology_revisions_source_channel'
      AND conrelid = 'ontology_revisions'::regclass
  ) THEN
    ALTER TABLE ontology_revisions
      ADD CONSTRAINT chk_ontology_revisions_source_channel
      CHECK (source_channel IN ('web', 'mcp', 'assistant', 'system'));
  END IF;
END $$;

-- 6. 커스텀 TBox 유형 저장을 허용하도록 기존 namespace / domain_group CHECK 제약 안전 완화
-- embedding vector(1536) 컬럼은 그대로 보존합니다.
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'ontology_entities'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%namespace%IN%'
        OR pg_get_constraintdef(oid) ILIKE '%domain_group%IN%'
        OR pg_get_constraintdef(oid) ILIKE '%namespace = ANY%'
        OR pg_get_constraintdef(oid) ILIKE '%domain_group = ANY%'
      )
  LOOP
    EXECUTE format('ALTER TABLE ontology_entities DROP CONSTRAINT %I', rec.conname);
  END LOOP;
END $$;

-- 7. 코어 엔티티 유형 시드 (코어 10종 + 비코어 기본 예시 vendors 1종)
INSERT INTO kb_entity_types (
  slug, namespace, label, key_prefix, icon, description, is_core,
  required_fields, optional_fields, default_template, invariant_code
)
VALUES
  (
    'hosts', 'infra', '서버', 'infra.host.', 'solar:server-square-linear',
    '클라우드·온프레미스 호스트 및 클러스터 정보', true,
    '["hostname"]'::jsonb,
    '["ip","provider","region","os","note"]'::jsonb,
    '{"hostname":"","provider":"","region":""}'::jsonb,
    NULL
  ),
  (
    'services', 'service', '서비스', 'service.', 'solar:widget-4-linear',
    '실행 중인 API·워커·내부 서비스 정보', true,
    '["name"]'::jsonb,
    '["host","owner","runtime","port","url","secrets","policies","depends_on","note"]'::jsonb,
    '{"name":"","runtime":"","owner":""}'::jsonb,
    NULL
  ),
  (
    'products', 'product', '제품', 'product.', 'solar:box-linear',
    '조직이 개발·운영하는 제품과 저장소 매핑', true,
    '["name","repo","visibility"]'::jsonb,
    '["site","hosting","owner","policies","secrets","depends_on","note"]'::jsonb,
    '{"name":"","repo":"org/repo","visibility":"private"}'::jsonb,
    NULL
  ),
  (
    'domains', 'infra', '도메인', 'infra.domain.', 'solar:global-linear',
    'DNS 도메인 및 제공자 정보', true,
    '["domain","provider"]'::jsonb,
    '["subdomain_rule","registrar","note"]'::jsonb,
    '{"domain":"","provider":"Cloudflare"}'::jsonb,
    NULL
  ),
  (
    'accounts', 'infra', '계정', 'infra.account.', 'solar:user-id-linear',
    '공용 이메일·클라우드·SaaS 조직 계정 정보', true,
    '[]'::jsonb,
    '["email","org","purpose","owner","note"]'::jsonb,
    '{"email":"","purpose":""}'::jsonb,
    NULL
  ),
  (
    'secrets', 'secret', '보안 키', 'secret.', 'solar:key-minimalistic-linear',
    '실물 값 없는 환경변수 이름표와 금고 위치 정보', true,
    '["env","stored_in"]'::jsonb,
    '["scope","rotation_policy","note"]'::jsonb,
    '{"env":"API_KEY","stored_in":["1Password"]}'::jsonb,
    'secret_no_raw_value'
  ),
  (
    'policies', 'policy', '정책', 'policy.', 'solar:shield-check-linear',
    '보안·배포·운영 의사결정 규칙', true,
    '["title","rule"]'::jsonb,
    '["scope","owner","note"]'::jsonb,
    '{"title":"","rule":"","scope":"all"}'::jsonb,
    NULL
  ),
  (
    'roles', 'role', '역할', 'role.', 'solar:users-group-rounded-linear',
    '담당 역할 및 승인 권한 정의', true,
    '["name"]'::jsonb,
    '["email_ref","approves","note"]'::jsonb,
    '{"name":"","approves":[]}'::jsonb,
    NULL
  ),
  (
    'glossary', 'glossary', '용어', 'glossary.', 'solar:book-2-linear',
    '사내 공통 용어·약어 정의', true,
    '["term","meaning"]'::jsonb,
    '["aliases","note"]'::jsonb,
    '{"term":"","meaning":"","aliases":[]}'::jsonb,
    NULL
  ),
  (
    'hr', 'hr', '인사', 'hr.', 'solar:card-2-linear',
    '조직 인사·팀 운영 참조 정보', true,
    '[]'::jsonb,
    '["title","name","department","note"]'::jsonb,
    '{"name":"","department":""}'::jsonb,
    NULL
  ),
  (
    'vendors', 'vendor', '외부 벤더', 'vendor.', 'solar:buildings-2-linear',
    '외부 SaaS·클라우드·협력사 계약 참조 예시', false,
    '["name"]'::jsonb,
    '["category","contract_url","contact_email","note"]'::jsonb,
    '{"name":"","category":"SaaS"}'::jsonb,
    NULL
  )
ON CONFLICT (slug) DO NOTHING;

-- 8. 코어 1급 관계 유형 시드 (10종)
INSERT INTO kb_relation_types (
  key, label, inverse_label, from_types, to_types, description, is_core
)
VALUES
  (
    'authenticates_with', '인증함', '인증됨',
    '["services","products","hosts","accounts"]'::jsonb, '["secrets"]'::jsonb,
    '서비스·제품이 보안 키 이름표를 사용해 인증합니다.', true
  ),
  (
    'hosted_on', '호스팅됨', '호스팅함',
    '["services","products"]'::jsonb, '["hosts"]'::jsonb,
    '서비스·제품이 실행되는 호스트 서버입니다.', true
  ),
  (
    'exposes_domain', '연결 도메인', '연결된 제품',
    '["services","products"]'::jsonb, '["domains"]'::jsonb,
    '외부에 노출되는 도메인 연결입니다.', true
  ),
  (
    'owned_by', '담당함', '담당 대상',
    '["services","products","domains","accounts","policies","hosts"]'::jsonb, '["roles","hr"]'::jsonb,
    '운영 책임 역할 또는 담당자입니다.', true
  ),
  (
    'approved_by', '승인권자', '승인 대상',
    '["policies","services","products","secrets"]'::jsonb, '["roles"]'::jsonb,
    '변경 승인 권한을 가진 역할입니다.', true
  ),
  (
    'governed_by_policy', '적용 정책', '대상 제품',
    '["products","services"]'::jsonb, '["policies"]'::jsonb,
    '준수해야 할 운영·보안 정책입니다.', true
  ),
  (
    'depends_on', '의존함', '피의존',
    '["services","products","hosts"]'::jsonb, '["services","products","hosts","vendors"]'::jsonb,
    '실행에 필요한 상위 서비스·인프라·외부 벤더 의존성입니다.', true
  ),
  (
    'hosting_dns', 'DNS 연결', 'DNS 대상',
    '["products","services"]'::jsonb, '["domains"]'::jsonb,
    '호스팅 DNS 레코드가 가리키는 도메인입니다.', true
  ),
  (
    'email_ref', '계정 연결', '연결 역할',
    '["roles"]'::jsonb, '["accounts"]'::jsonb,
    '역할에 연결된 대표 공용 계정입니다.', true
  ),
  (
    'references', '참조', '피참조',
    '[]'::jsonb, '[]'::jsonb,
    '유형 제한 없는 일반 지식 참조 관계입니다.', true
  )
ON CONFLICT (key) DO NOTHING;

-- 9. 코어 제약·점검 규칙 시드 (5종)
INSERT INTO kb_constraints (
  id, code, label, target_type, rule_kind, config, is_locked, enabled
)
VALUES
  (
    'core-secret-no-raw', 'secret_no_raw_value', '보안 키 실물 값 저장 차단',
    'secrets', 'no_raw_secret',
    '{"forbiddenFields":["value","secretValue","plainValue","rawToken","password"]}'::jsonb,
    true, true
  ),
  (
    'core-service-owned-by', 'service_requires_owner', '서비스 담당자(owned_by) 필수 연결',
    'services', 'required_relation',
    '{"relationType":"owned_by"}'::jsonb,
    false, true
  ),
  (
    'core-product-owned-by', 'product_requires_owner', '제품 담당자(owned_by) 필수 연결',
    'products', 'required_relation',
    '{"relationType":"owned_by"}'::jsonb,
    false, true
  ),
  (
    'core-secret-orphan-warn', 'secret_orphan_warning', '보안 키 연결(authenticates_with) 권고',
    'secrets', 'orphan_warning',
    '{"relationType":"authenticates_with","direction":"incoming"}'::jsonb,
    false, true
  ),
  (
    'core-expiring-soon-14d', 'expiring_soon_14d', '만료 14일 전 경고',
    '*', 'expiring_soon',
    '{"days":14}'::jsonb,
    false, true
  )
ON CONFLICT (id) DO NOTHING;
