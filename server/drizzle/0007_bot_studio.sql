-- ============================================================================
-- Den v0.5 — 봇 스튜디오 (조직 봇 · 개인 멀티 봇 · 외형 · 루틴 · 토큰/비용 통계)
-- ============================================================================

DROP INDEX IF EXISTS uq_assistant_profiles_personal_owner;

ALTER TABLE assistant_profiles
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS avatar_shape text NOT NULL DEFAULT 'cat',
  ADD COLUMN IF NOT EXISTS avatar_color text NOT NULL DEFAULT 'emerald',
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS routines jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

UPDATE assistant_profiles
  SET is_default = true
  WHERE scope = 'personal' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_assistant_profiles_scope_active
  ON assistant_profiles (scope, owner_user_id, updated_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE assistant_memories
  ADD COLUMN IF NOT EXISTS profile_id uuid REFERENCES assistant_profiles(id) ON DELETE CASCADE;

UPDATE assistant_memories m
  SET profile_id = p.id
  FROM assistant_profiles p
  WHERE m.profile_id IS NULL
    AND m.scope = 'personal'
    AND p.scope = 'personal'
    AND p.owner_user_id = m.owner_user_id
    AND p.is_default = true;

CREATE INDEX IF NOT EXISTS idx_assistant_memories_profile_active
  ON assistant_memories (profile_id, importance DESC, updated_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE assistant_messages
  ADD COLUMN IF NOT EXISTS input_tokens integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS output_tokens integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS estimated_cost_usd double precision NOT NULL DEFAULT 0;
