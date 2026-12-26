-- 0015_roles_v2_domain_permissions.sql
-- 7도메인 × 행위 수준(15키) 단일 권한 모델 전환 · 1인 1역할 정규화
-- 기존 0014 마이그레이션은 불변으로 유지하고 이 파일에서 무손실 이관합니다.

-- ============================================================================
-- 1. 기본 시스템 역할 3종(소유자 · 관리자 · 멤버)을 v2 15키 표준으로 갱신
-- ============================================================================

UPDATE roles
SET
  name = '소유자',
  description = '모든 영역을 관리하며 축소하거나 삭제할 수 없어요.',
  permissions = ARRAY[
    'settings.read', 'settings.manage',
    'directory.read', 'directory.manage',
    'roles.read', 'roles.manage',
    'audit.read',
    'agents.use', 'agents.manage',
    'apps.use', 'apps.publish', 'apps.approve',
    'knowledge.read', 'knowledge.propose', 'knowledge.write'
  ]::text[],
  updated_at = now()
WHERE id = '00000000-0000-4000-8000-000000000001';

UPDATE roles
SET
  description = '워크스페이스 운영 전반을 관리해요. 본인 역할 해제는 차단돼요.',
  permissions = ARRAY[
    'settings.read', 'settings.manage',
    'directory.read', 'directory.manage',
    'roles.read', 'roles.manage',
    'audit.read',
    'agents.use', 'agents.manage',
    'apps.use', 'apps.publish', 'apps.approve',
    'knowledge.read', 'knowledge.propose', 'knowledge.write'
  ]::text[],
  updated_at = now()
WHERE id = '00000000-0000-4000-8000-000000000002';

UPDATE roles
SET
  description = '협업과 개인 에이전트, 앱 사용, 지식 제안을 이용해요.',
  permissions = ARRAY[
    'agents.use',
    'apps.use',
    'knowledge.read', 'knowledge.propose'
  ]::text[],
  updated_at = now()
WHERE id = '00000000-0000-4000-8000-000000000003';

-- ============================================================================
-- 2. 기존 커스텀 역할의 레거시 권한 키 → v2 15키(+ implies) 무손실 변환
-- ============================================================================

UPDATE roles r
SET
  permissions = COALESCE(
    (
      SELECT array_agg(DISTINCT mapped.v2_key ORDER BY mapped.v2_key)
      FROM unnest(r.permissions) AS legacy(key)
      CROSS JOIN LATERAL (
        SELECT unnest(
          CASE legacy.key
            WHEN 'org.settings' THEN ARRAY['settings.read', 'settings.manage']
            WHEN 'git.manage' THEN ARRAY['settings.read', 'settings.manage']
            WHEN 'org.members' THEN ARRAY['directory.read', 'directory.manage', 'roles.read', 'roles.manage']
            WHEN 'org.audit' THEN ARRAY['audit.read']
            WHEN 'chat.use' THEN ARRAY['agents.use']
            WHEN 'bots.personal' THEN ARRAY['agents.use']
            WHEN 'bots.org.manage' THEN ARRAY['agents.use', 'agents.manage']
            WHEN 'apps.personal' THEN ARRAY['apps.use']
            WHEN 'mcp.token' THEN ARRAY['apps.use']
            WHEN 'apps.team.publish' THEN ARRAY['apps.use', 'apps.publish']
            WHEN 'apps.approve' THEN ARRAY['apps.use', 'apps.publish', 'apps.approve']
            WHEN 'skills.read' THEN ARRAY['knowledge.read']
            WHEN 'ontology.read' THEN ARRAY['knowledge.read']
            WHEN 'skills.propose' THEN ARRAY['knowledge.read', 'knowledge.propose']
            WHEN 'ontology.propose' THEN ARRAY['knowledge.read', 'knowledge.propose']
            WHEN 'ontology.write' THEN ARRAY['knowledge.read', 'knowledge.propose', 'knowledge.write']
            -- 이미 v2 키인 경우 implies 포함 유지
            WHEN 'settings.read' THEN ARRAY['settings.read']
            WHEN 'settings.manage' THEN ARRAY['settings.read', 'settings.manage']
            WHEN 'directory.read' THEN ARRAY['directory.read']
            WHEN 'directory.manage' THEN ARRAY['directory.read', 'directory.manage']
            WHEN 'roles.read' THEN ARRAY['roles.read']
            WHEN 'roles.manage' THEN ARRAY['roles.read', 'roles.manage']
            WHEN 'audit.read' THEN ARRAY['audit.read']
            WHEN 'agents.use' THEN ARRAY['agents.use']
            WHEN 'agents.manage' THEN ARRAY['agents.use', 'agents.manage']
            WHEN 'apps.use' THEN ARRAY['apps.use']
            WHEN 'apps.publish' THEN ARRAY['apps.use', 'apps.publish']
            WHEN 'knowledge.read' THEN ARRAY['knowledge.read']
            WHEN 'knowledge.propose' THEN ARRAY['knowledge.read', 'knowledge.propose']
            WHEN 'knowledge.write' THEN ARRAY['knowledge.read', 'knowledge.propose', 'knowledge.write']
            ELSE ARRAY[]::text[]
          END
        ) AS v2_key
      ) AS mapped
    ),
    ARRAY[]::text[]
  ),
  updated_at = now()
WHERE r.is_system = false;

-- ============================================================================
-- 3. user_roles 1인 1역할 정규화 (owner > admin > 커스텀(position 순) > member)
-- ============================================================================

WITH ranked AS (
  SELECT
    ur.user_id,
    ur.role_id,
    ROW_NUMBER() OVER (
      PARTITION BY ur.user_id
      ORDER BY
        CASE
          WHEN r.is_system AND r.slug = 'owner' THEN 0
          WHEN r.is_system AND r.slug = 'admin' THEN 1
          WHEN NOT r.is_system THEN 2
          ELSE 3
        END ASC,
        r.position ASC,
        ur.created_at ASC,
        ur.role_id ASC
    ) AS rn
  FROM user_roles ur
  INNER JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
)
DELETE FROM user_roles ur
USING ranked rk
WHERE ur.user_id = rk.user_id
  AND ur.role_id = rk.role_id
  AND rk.rn > 1;

-- 삭제된 역할을 가리키는 고아 매핑 정리
DELETE FROM user_roles ur
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.id = ur.role_id AND r.deleted_at IS NULL
);

-- 역할이 없는 활성 유저는 기본 '멤버' 역할 부여
INSERT INTO user_roles (user_id, role_id)
SELECT u.id, '00000000-0000-4000-8000-000000000003'::uuid
FROM users u
WHERE u.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id
  )
ON CONFLICT (user_id, role_id) DO NOTHING;
