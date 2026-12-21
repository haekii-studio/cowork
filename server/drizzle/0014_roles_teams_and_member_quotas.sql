-- 0014_roles_teams_and_member_quotas.sql
-- 도메인 1: 조직 · 멤버 · 역할(다중 + 기능 스위치 16종) · 팀(선택적 계층 트리 + 겸직 N:M) · 월 AI 토큰 한도 및 billing_source
-- 운영 중인 DB의 기존 users.role · groups · group_members · user_invitations · app_manifests 데이터를 무손실 이관합니다.

-- ============================================================================
-- 1. users 확장: 자유 타이틀 · 월간 AI 토큰 한도 · 하드 차단 여부 · 경고 발송 월 기록
-- ============================================================================

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS monthly_token_limit bigint;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS quota_enforce_hard_block boolean NOT NULL DEFAULT false;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS quota_warn_80_month text;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS quota_warn_100_month text;

-- ============================================================================
-- 2. roles · user_roles 신설 (권한 스위치 16종 전담, Discord식 다중 부여)
-- ============================================================================

CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  position integer NOT NULL DEFAULT 0,
  is_system boolean NOT NULL DEFAULT false,
  permissions text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_slug_active
  ON roles (slug)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_role_id
  ON user_roles (role_id);

-- 기본 시스템 역할 3종 시드 (결정론적 UUID로 멱등 보장)
INSERT INTO roles (id, slug, name, description, position, is_system, permissions)
VALUES
  (
    '00000000-0000-4000-8000-000000000001',
    'owner',
    '오너',
    '워크스페이스 최고 권한입니다. 삭제하거나 권한을 줄일 수 없습니다.',
    0,
    true,
    ARRAY[
      'org.settings', 'org.members', 'org.audit',
      'apps.personal', 'apps.team.publish', 'apps.approve',
      'mcp.token', 'skills.read', 'skills.propose', 'git.manage',
      'ontology.read', 'ontology.propose', 'ontology.write',
      'chat.use', 'bots.personal', 'bots.org.manage'
    ]::text[]
  ),
  (
    '00000000-0000-4000-8000-000000000002',
    'admin',
    '관리자',
    '멤버·역할·팀, 앱 승인, 조직 봇과 워크스페이스 설정을 관리합니다.',
    1,
    true,
    ARRAY[
      'org.settings', 'org.members', 'org.audit',
      'apps.personal', 'apps.team.publish', 'apps.approve',
      'mcp.token', 'skills.read', 'skills.propose', 'git.manage',
      'ontology.read', 'ontology.propose', 'ontology.write',
      'chat.use', 'bots.personal', 'bots.org.manage'
    ]::text[]
  ),
  (
    '00000000-0000-4000-8000-000000000003',
    'member',
    '멤버',
    '기본 팀원 권한입니다. 채팅, 개인 봇, 지식 조회·제안, 개인 앱을 사용합니다.',
    2,
    true,
    ARRAY[
      'apps.personal',
      'mcp.token', 'skills.read', 'skills.propose',
      'ontology.read', 'ontology.propose',
      'chat.use', 'bots.personal'
    ]::text[]
  )
ON CONFLICT (id) DO NOTHING;

-- 기존 users.role → user_roles 무손실 이관
INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id
FROM users u
INNER JOIN roles r
  ON r.slug = u.role
 AND r.is_system = true
 AND r.deleted_at IS NULL
ON CONFLICT (user_id, role_id) DO NOTHING;

-- 기존 groups · group_members → roles · user_roles 무손실 이관 (group.id 보존으로 app_manifests 참조 유지)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'groups'
  ) THEN
    INSERT INTO roles (id, slug, name, description, position, is_system, permissions, created_at, updated_at, deleted_at)
    SELECT
      g.id,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM roles r
          WHERE r.slug = g.slug AND r.deleted_at IS NULL AND r.id <> g.id
        )
        THEN left('group-' || g.slug, 48)
        ELSE g.slug
      END,
      g.name,
      g.description,
      100,
      false,
      ARRAY[]::text[],
      g.created_at,
      g.updated_at,
      g.deleted_at
    FROM groups g
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'group_members'
  ) THEN
    INSERT INTO user_roles (user_id, role_id, created_at)
    SELECT gm.user_id, gm.group_id, gm.created_at
    FROM group_members gm
    INNER JOIN users u ON u.id = gm.user_id
    INNER JOIN roles r ON r.id = gm.group_id
    ON CONFLICT (user_id, role_id) DO NOTHING;
  END IF;
END $$;

-- ============================================================================
-- 3. teams · team_members 신설 (선택적 계층 트리 + 겸직 N:M + 대표 소속 is_primary)
-- ============================================================================

CREATE TABLE IF NOT EXISTS teams (
  id uuid PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  parent_id uuid REFERENCES teams(id) ON DELETE SET NULL,
  lead_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_teams_slug_active
  ON teams (slug)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_teams_parent_position
  ON teams (parent_id, position)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS team_members (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_team_members_primary_user
  ON team_members (user_id)
  WHERE is_primary = true;

CREATE INDEX IF NOT EXISTS idx_team_members_user_id
  ON team_members (user_id);

-- ============================================================================
-- 4. 초대장 다중 역할 부여 · 인앱 역할 기반 접근 제어 이관
-- ============================================================================

ALTER TABLE user_invitations
  ADD COLUMN IF NOT EXISTS role_ids uuid[] NOT NULL DEFAULT '{}';

UPDATE user_invitations ui
SET role_ids = ARRAY[r.id]
FROM roles r
WHERE cardinality(ui.role_ids) = 0
  AND r.slug = ui.role
  AND r.is_system = true
  AND r.deleted_at IS NULL;

ALTER TABLE app_manifests
  ADD COLUMN IF NOT EXISTS allowed_role_ids uuid[] NOT NULL DEFAULT '{}';

UPDATE app_manifests am
SET allowed_role_ids = COALESCE(
  (
    SELECT array_agg(DISTINCT r.id)
    FROM unnest(am.allowed_group_ids) AS gid
    INNER JOIN roles r ON r.id = gid AND r.deleted_at IS NULL
  ),
  '{}'::uuid[]
)
WHERE cardinality(am.allowed_role_ids) = 0
  AND cardinality(am.allowed_group_ids) > 0;

-- ============================================================================
-- 5. AI 토큰 사용량 과금 주체 분리 축 (billing_source: 'org' | 'personal')
-- ============================================================================

ALTER TABLE assistant_messages
  ADD COLUMN IF NOT EXISTS billing_source text NOT NULL DEFAULT 'org';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'assistant_messages_billing_source_check'
  ) THEN
    ALTER TABLE assistant_messages
      ADD CONSTRAINT assistant_messages_billing_source_check
      CHECK (billing_source IN ('org', 'personal'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_assistant_messages_billing_created
  ON assistant_messages (billing_source, created_at DESC);

ALTER TABLE chat_bot_runs
  ADD COLUMN IF NOT EXISTS billing_source text NOT NULL DEFAULT 'org';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chat_bot_runs_billing_source_check'
  ) THEN
    ALTER TABLE chat_bot_runs
      ADD CONSTRAINT chat_bot_runs_billing_source_check
      CHECK (billing_source IN ('org', 'personal'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_chat_bot_runs_billing_created
  ON chat_bot_runs (billing_source, started_at DESC);
