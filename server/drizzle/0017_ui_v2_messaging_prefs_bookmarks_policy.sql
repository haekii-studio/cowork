-- ADR-0010 §5 2차 승격: 대화방별 설정 · 북마크 · 관리자 메시징 정책 DB 영속화

-- 1. 대화방 확장 설정
ALTER TABLE chat_rooms
  ADD COLUMN IF NOT EXISTS room_type text NOT NULL DEFAULT 'channel_public',
  ADD COLUMN IF NOT EXISTS default_bot_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS override_model text,
  ADD COLUMN IF NOT EXISTS override_thinking text,
  ADD COLUMN IF NOT EXISTS approval_policy text NOT NULL DEFAULT 'read_auto',
  ADD COLUMN IF NOT EXISTS retention_days integer NOT NULL DEFAULT 0;

-- 2. 대화방 참여자별 알림 단계 · 숨김
ALTER TABLE chat_room_members
  ADD COLUMN IF NOT EXISTS notify_mode text NOT NULL DEFAULT 'mentions',
  ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;

UPDATE chat_room_members
SET notify_mode = 'mute'
WHERE muted = true;

-- 3. 메시지 북마크
CREATE TABLE IF NOT EXISTS chat_message_bookmarks (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_message_bookmarks_user_saved
  ON chat_message_bookmarks (user_id, saved_at DESC);

-- 4. 워크스페이스 메시징 · 거버넌스 정책 (단일 행)
CREATE TABLE IF NOT EXISTS workspace_messaging_policy (
  id integer PRIMARY KEY CHECK (id = 1),
  default_channel_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  edit_window_hours integer NOT NULL DEFAULT 24,
  max_attachment_mb integer NOT NULL DEFAULT 25,
  link_preview_enabled boolean NOT NULL DEFAULT true,
  approval_roles text[] NOT NULL DEFAULT ARRAY['소유자','관리자']::text[],
  monthly_budget_usd integer NOT NULL DEFAULT 250,
  allow_model_override boolean NOT NULL DEFAULT true,
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
