-- ADR-0010 §5 1차 승격: 팀·멤버·초대·에이전트 확장, 스토리지 설정, 계정 선호·상태 DB 영속화

-- 1. 팀 컬러 · 선택형 아이콘
ALTER TABLE teams
  ADD COLUMN IF NOT EXISTS color_hex text NOT NULL DEFAULT '#2563EB',
  ADD COLUMN IF NOT EXISTS icon text;

-- 2. 멤버 선택 필드
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS birth_date text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';

-- 3. 초대 시 지정 팀
ALTER TABLE user_invitations
  ADD COLUMN IF NOT EXISTS team_id uuid REFERENCES teams(id) ON DELETE SET NULL;

-- 4. 에이전트 확장 필드 (핸들 · 실행 엔진 · ACP 엔드포인트 · 추론 강도 · 호출 범위 · 핵심 연결 · 비활성 장비)
ALTER TABLE assistant_profiles
  ADD COLUMN IF NOT EXISTS handle text,
  ADD COLUMN IF NOT EXISTS engine text NOT NULL DEFAULT 'builtin',
  ADD COLUMN IF NOT EXISTS acp_endpoint text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS thinking_level text NOT NULL DEFAULT '보통',
  ADD COLUMN IF NOT EXISTS invoke_scope text NOT NULL DEFAULT '전체',
  ADD COLUMN IF NOT EXISTS core_connections_json jsonb NOT NULL DEFAULT '{"knowledge":true,"feed":true,"memory":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS disabled_equipment_keys text[] NOT NULL DEFAULT '{}'::text[];

-- 5. 기본 문구 DB 정규화
ALTER TABLE assistant_profiles ALTER COLUMN name SET DEFAULT 'Co-op 에이전트';

UPDATE assistant_profiles
SET
  name = 'Co-op 에이전트',
  description = '워크스페이스 지식과 대화 맥락을 바탕으로 업무를 돕는 기본 에이전트'
WHERE scope = 'personal'
  AND is_default = true
  AND (
    name LIKE '%의 개인 비서'
    OR name IN ('Den 개인 비서', 'Co-op 개인 비서')
  );

UPDATE chat_rooms
SET name = 'Co-op 에이전트'
WHERE kind = 'bot_dm'
  AND (
    name LIKE '%의 개인 비서'
    OR name IN ('Den 개인 비서', 'Co-op 개인 비서')
  );

ALTER TABLE workspace_branding ALTER COLUMN name SET DEFAULT 'Co-op';
ALTER TABLE workspace_branding ALTER COLUMN tagline SET DEFAULT '팀의 대화와 사내 앱이 모이는 공간';

-- 6. 워크스페이스 스토리지 설정 (단일 행)
CREATE TABLE IF NOT EXISTS workspace_storage_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  driver text NOT NULL DEFAULT 'local_cas',
  bucket text NOT NULL DEFAULT '',
  region text NOT NULL DEFAULT 'auto',
  endpoint text NOT NULL DEFAULT '',
  access_key_id text NOT NULL DEFAULT '',
  secret_access_key_encrypted text,
  public_cdn_url text NOT NULL DEFAULT '',
  path_style boolean NOT NULL DEFAULT false,
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. 사용자 개인 선호 · 상태
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bio text NOT NULL DEFAULT '',
  timezone text NOT NULL DEFAULT 'Asia/Seoul (UTC+9)',
  status_presets_json jsonb NOT NULL DEFAULT '[{"id":"focus","label":"집중 작업 중","clearLabel":"2시간"},{"id":"meeting","label":"회의 중","clearLabel":"1시간"},{"id":"lunch","label":"점심 식사","clearLabel":"1시간"},{"id":"vacation","label":"휴가 중","clearLabel":"직접 해제"}]'::jsonb,
  notification_prefs_json jsonb NOT NULL DEFAULT '{"globalLevel":"mentions","dndEnabled":true,"dndStart":"19:00","dndEnd":"09:00","dndWeekends":true,"pushEnabled":true,"emailDigestEnabled":true,"approvalPriorityEnabled":true,"soundEnabled":false,"keywords":["장애","배포","긴급"]}'::jsonb,
  chat_prefs_json jsonb NOT NULL DEFAULT '{"sendKey":"enter","density":"comfortable","clockFormat":"24h","linkPreviews":true,"codeWrap":true,"expandThinking":false,"showToolPayload":true,"showModelMeta":true,"allowedTools":[]}'::jsonb,
  presence_status text NOT NULL DEFAULT 'online',
  status_message text NOT NULL DEFAULT '',
  status_clear_label text NOT NULL DEFAULT '지우지 않음',
  status_updated_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
