-- ============================================================================
-- Den Phase 2 (v0.2) — 1:1 개인 비서 · LLM 프로바이더 · 개인 장기 기억 · 승인 카드
-- ============================================================================

CREATE TABLE IF NOT EXISTS llm_providers (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  provider_type text NOT NULL CHECK (provider_type IN ('openai', 'anthropic', 'google', 'openai_compatible')),
  base_url text,
  default_model text NOT NULL,
  api_key_encrypted text NOT NULL,
  api_key_hint text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_llm_providers_single_default
  ON llm_providers (is_default)
  WHERE is_default = true AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS assistant_profiles (
  id uuid PRIMARY KEY,
  scope text NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'team', 'org')),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Den 개인 비서',
  system_instructions text NOT NULL DEFAULT '',
  preferred_provider_id uuid REFERENCES llm_providers(id) ON DELETE SET NULL,
  preferred_model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_assistant_profiles_personal_owner
  ON assistant_profiles (owner_user_id)
  WHERE scope = 'personal';

CREATE TABLE IF NOT EXISTS assistant_equipments (
  id uuid PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES assistant_profiles(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('skill', 'mcp')),
  canonical_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_assistant_equipments_profile_key
  ON assistant_equipments (profile_id, canonical_key);

CREATE TABLE IF NOT EXISTS assistant_memories (
  id uuid PRIMARY KEY,
  scope text NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'team', 'org')),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'preference' CHECK (category IN ('preference', 'fact', 'workflow', 'project')),
  content text NOT NULL,
  importance integer NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  source_thread_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_assistant_memories_owner_active
  ON assistant_memories (owner_user_id, importance DESC, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS assistant_threads (
  id uuid PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES assistant_profiles(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '새 대화',
  rolling_summary text NOT NULL DEFAULT '',
  summarized_until_seq integer NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_assistant_threads_owner_recent
  ON assistant_threads (owner_user_id, last_message_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS assistant_messages (
  id uuid PRIMARY KEY,
  thread_id uuid NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL DEFAULT '',
  tool_calls jsonb NOT NULL DEFAULT '[]'::jsonb,
  model_used text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_assistant_messages_thread_seq
  ON assistant_messages (thread_id, seq);

CREATE TABLE IF NOT EXISTS assistant_approvals (
  id uuid PRIMARY KEY,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  message_id uuid REFERENCES assistant_messages(id) ON DELETE SET NULL,
  tool_name text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  tool_args jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'rejected', 'failed')),
  result_summary text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assistant_approvals_thread
  ON assistant_approvals (thread_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_assistant_approvals_owner_status
  ON assistant_approvals (owner_user_id, status, created_at DESC);
