-- ============================================================================
-- Den Phase 1.5 — Feed (AI 에이전트 보고 · 팀 소식 · 링크 프리뷰 · 미디어 · 반응)
-- ============================================================================

CREATE TABLE IF NOT EXISTS feed_posts (
  id uuid PRIMARY KEY,
  author_type text NOT NULL CHECK (author_type IN ('user', 'agent', 'system')),
  author_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  author_handle text NOT NULL,
  author_avatar_style text NOT NULL DEFAULT 'aura' CHECK (author_avatar_style IN ('aura', 'pastel', 'tile')),
  author_badge text,
  post_kind text NOT NULL DEFAULT 'post' CHECK (post_kind IN ('post', 'agent_report', 'announcement', 'approval_notice')),
  visibility text NOT NULL DEFAULT 'org' CHECK (visibility IN ('org', 'project', 'admin_only')),
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT '',
  body text NOT NULL,
  media jsonb NOT NULL DEFAULT '[]'::jsonb,
  link_previews jsonb NOT NULL DEFAULT '[]'::jsonb,
  entity_refs text[] NOT NULL DEFAULT '{}'::text[],
  tags text[] NOT NULL DEFAULT '{}'::text[],
  pinned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_feed_posts_timeline
  ON feed_posts (pinned DESC, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_feed_posts_visibility_kind
  ON feed_posts (visibility, post_kind, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_feed_posts_project
  ON feed_posts (project_id, created_at DESC)
  WHERE deleted_at IS NULL AND project_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS feed_reactions (
  post_id uuid NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (emoji IN ('thumbs_up', 'heart', 'sparkles', 'rocket', 'eyes')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_feed_reactions_post
  ON feed_reactions (post_id);
