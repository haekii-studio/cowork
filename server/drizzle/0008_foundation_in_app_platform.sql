-- ADR 0007: 인앱 플랫폼 및 파운데이션 스키마 (초대 · 평면 그룹 · OTP · OAuth 2.0 · 알림 · 앱 파일 · 감사 로그 · SMTP · 인앱 명세/설치)

-- ============================================================================
-- 1. identity 확장: OTP 전용 계정 허용 · 조직원 초대 · 디스코드식 평면 그룹 · OTP · OAuth 2.0
-- ============================================================================

ALTER TABLE users
  ALTER COLUMN password_hash DROP NOT NULL;

CREATE TABLE IF NOT EXISTS user_invitations (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  invited_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_invitations_pending_email
  ON user_invitations (lower(email))
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_invitations_created_at
  ON user_invitations (created_at DESC);

CREATE TABLE IF NOT EXISTS groups (
  id uuid PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_groups_slug_active
  ON groups (slug)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS group_members (
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_user_id
  ON group_members (user_id);

CREATE TABLE IF NOT EXISTS auth_otps (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  code_hash text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('login', 'password_reset')),
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_otps_email_purpose_created
  ON auth_otps (lower(email), purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS oauth_clients (
  id uuid PRIMARY KEY,
  client_id text NOT NULL UNIQUE,
  client_secret_hash text,
  app_slug text NOT NULL,
  name text NOT NULL,
  redirect_uris text[] NOT NULL DEFAULT '{}',
  allowed_origins text[] NOT NULL DEFAULT '{}',
  allowed_scopes text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_oauth_clients_app_slug
  ON oauth_clients (app_slug);

CREATE TABLE IF NOT EXISTS oauth_grants (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  approved_scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_oauth_grants_active_user_client
  ON oauth_grants (user_id, client_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_oauth_grants_user_id
  ON oauth_grants (user_id);

CREATE TABLE IF NOT EXISTS oauth_tokens (
  id uuid PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  token_type text NOT NULL CHECK (token_type IN ('code', 'access', 'refresh')),
  token_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}',
  pkce_challenge text,
  pkce_method text,
  redirect_uri text,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_oauth_tokens_grant_id
  ON oauth_tokens (grant_id);

-- ============================================================================
-- 2. catalog 확장: app 유형 · 인앱 실행 명세 · 조직/개인 설치
-- ============================================================================

ALTER TABLE catalog_items
  DROP CONSTRAINT IF EXISTS catalog_items_item_type_check;

ALTER TABLE catalog_items
  ADD CONSTRAINT catalog_items_item_type_check
  CHECK (item_type IN ('guide', 'skill', 'mcp', 'bundle', 'app'));

CREATE TABLE IF NOT EXISTS app_manifests (
  catalog_item_id uuid PRIMARY KEY REFERENCES catalog_items(id) ON DELETE CASCADE,
  launch_url text NOT NULL,
  admin_url text,
  mcp_url text,
  allowed_origins text[] NOT NULL DEFAULT '{}',
  auth_mode text NOT NULL DEFAULT 'none' CHECK (auth_mode IN ('none', 'oauth')),
  oauth_client_id text,
  requested_scopes text[] NOT NULL DEFAULT '{}',
  allowed_group_ids uuid[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_installations (
  id uuid PRIMARY KEY,
  catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('org', 'personal')),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  pinned boolean NOT NULL DEFAULT false,
  installed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (scope = 'org' AND user_id IS NULL) OR
    (scope = 'personal' AND user_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_installations_org
  ON app_installations (catalog_item_id)
  WHERE scope = 'org';

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_installations_personal
  ON app_installations (catalog_item_id, user_id)
  WHERE scope = 'personal';

CREATE INDEX IF NOT EXISTS idx_app_installations_user_id
  ON app_installations (user_id)
  WHERE user_id IS NOT NULL;

-- ============================================================================
-- 3. 파운데이션: notifications · storage(app_files) · audit_logs · SMTP 설정
-- ============================================================================

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_slug text,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  deep_link_path text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON notifications (user_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS app_files (
  id uuid PRIMARY KEY,
  app_slug text NOT NULL,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  blob_sha256 text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_app_files_app_owner_created
  ON app_files (app_slug, owner_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  app_slug text,
  action text NOT NULL,
  target_type text,
  target_id text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created_at
  ON audit_logs (action, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_smtp_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  host text,
  port integer,
  secure boolean NOT NULL DEFAULT true,
  username text,
  password_encrypted text,
  from_address text,
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
