-- ============================================================================
-- Den v0.7 — 통합 메시징(DM · 그룹 · 봇 상시 방) · 첨부 · 자율 스케줄 · 전역 MCP 가드 완화 (ADR-0008)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 0. 전역 PAT 온톨로지·카탈로그 접근 감사 모드('pat_org_open') 허용
ALTER TABLE mcp_audit_logs
  DROP CONSTRAINT IF EXISTS mcp_audit_logs_guard_mode_check;

ALTER TABLE mcp_audit_logs
  ADD CONSTRAINT mcp_audit_logs_guard_mode_check
  CHECK (guard_mode IN ('project_query', 'marker_verified', 'initialize_open', 'pat_org_open', 'rejected'));

-- 1. 대화방 (dm / group / bot_dm)
CREATE TABLE IF NOT EXISTS chat_rooms (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('dm', 'group', 'bot_dm')),
  direct_key text,
  name text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  primary_bot_id uuid REFERENCES assistant_profiles(id) ON DELETE SET NULL,
  last_seq integer NOT NULL DEFAULT 0,
  context_reset_seq integer NOT NULL DEFAULT 0,
  rolling_summary text NOT NULL DEFAULT '',
  summarized_until_seq integer NOT NULL DEFAULT 0,
  last_message_preview text NOT NULL DEFAULT '',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_rooms_direct_key
  ON chat_rooms (direct_key)
  WHERE direct_key IS NOT NULL AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_rooms_last_message
  ON chat_rooms (last_message_at DESC)
  WHERE archived_at IS NULL;

-- 2. 대화방 참여자 (사람 user · 봇 bot 통합)
CREATE TABLE IF NOT EXISTS chat_room_members (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  member_type text NOT NULL CHECK (member_type IN ('user', 'bot')),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  bot_id uuid REFERENCES assistant_profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  last_read_seq integer NOT NULL DEFAULT 0,
  pinned boolean NOT NULL DEFAULT false,
  muted boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  CHECK (
    (member_type = 'user' AND user_id IS NOT NULL AND bot_id IS NULL)
    OR (member_type = 'bot' AND bot_id IS NOT NULL AND user_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_room_members_user_active
  ON chat_room_members (room_id, user_id)
  WHERE member_type = 'user' AND left_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_room_members_bot_active
  ON chat_room_members (room_id, bot_id)
  WHERE member_type = 'bot' AND left_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_room_members_user_rooms
  ON chat_room_members (user_id, pinned DESC, room_id)
  WHERE member_type = 'user' AND left_at IS NULL;

-- 3. 메시지 (방 단위 단조 seq · Tiptap JSON + plain text 검색 · 멱등 client_msg_id)
CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  client_msg_id text,
  sender_type text NOT NULL CHECK (sender_type IN ('user', 'bot', 'system')),
  sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_bot_id uuid REFERENCES assistant_profiles(id) ON DELETE SET NULL,
  message_kind text NOT NULL DEFAULT 'text'
    CHECK (message_kind IN ('text', 'system', 'context_reset', 'proactive')),
  body_text text NOT NULL DEFAULT '',
  body_doc jsonb,
  reply_to_message_id uuid REFERENCES chat_messages(id) ON DELETE SET NULL,
  mentions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  tool_calls_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  model_used text,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_messages_room_seq
  ON chat_messages (room_id, seq);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_messages_room_client_id
  ON chat_messages (room_id, client_msg_id)
  WHERE client_msg_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_body_trgm
  ON chat_messages USING gin (body_text gin_trgm_ops)
  WHERE deleted_at IS NULL;

-- 4. 첨부 파일 (CAS 기본 + S3/R2 추상화 + 이미지 CLS=0 크기 메타)
CREATE TABLE IF NOT EXISTS chat_attachments (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  message_id uuid REFERENCES chat_messages(id) ON DELETE CASCADE,
  uploaded_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  storage_driver text NOT NULL DEFAULT 'local_cas'
    CHECK (storage_driver IN ('local_cas', 's3', 'r2')),
  storage_key text NOT NULL,
  width integer,
  height integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_message
  ON chat_attachments (message_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_attachments_room_created
  ON chat_attachments (room_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- 5. 메시지 이모지 반응
CREATE TABLE IF NOT EXISTS chat_message_reactions (
  message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_chat_message_reactions_message
  ON chat_message_reactions (message_id);

-- 6. 봇 실행 로그 (토큰 · 비용 · 트리거 추적)
CREATE TABLE IF NOT EXISTS chat_bot_runs (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES assistant_profiles(id) ON DELETE CASCADE,
  trigger_type text NOT NULL CHECK (trigger_type IN ('dm', 'mention', 'schedule')),
  trigger_message_id uuid REFERENCES chat_messages(id) ON DELETE SET NULL,
  response_message_id uuid REFERENCES chat_messages(id) ON DELETE SET NULL,
  schedule_id uuid,
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
  model_used text,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  estimated_cost_usd double precision NOT NULL DEFAULT 0,
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_chat_bot_runs_room_started
  ON chat_bot_runs (room_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_bot_runs_bot_started
  ON chat_bot_runs (bot_id, started_at DESC);

-- 7. 대화방 내부 2단계 쓰기 승인 카드
CREATE TABLE IF NOT EXISTS chat_approvals (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  message_id uuid REFERENCES chat_messages(id) ON DELETE SET NULL,
  bot_id uuid REFERENCES assistant_profiles(id) ON DELETE SET NULL,
  requested_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  decided_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  tool_name text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  tool_args jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'executed', 'rejected', 'failed')),
  result_summary text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_approvals_room
  ON chat_approvals (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_approvals_requester_status
  ON chat_approvals (requested_by_user_id, status, created_at DESC);

-- 8. 봇 자율 스케줄 (once · 5필드 cron + IANA 타임존)
CREATE TABLE IF NOT EXISTS bot_schedules (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES assistant_profiles(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  prompt text NOT NULL,
  schedule_kind text NOT NULL CHECK (schedule_kind IN ('once', 'cron')),
  cron_expr text,
  run_at timestamptz,
  timezone text NOT NULL DEFAULT 'Asia/Seoul',
  enabled boolean NOT NULL DEFAULT true,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text CHECK (last_status IS NULL OR last_status IN ('ok', 'failed', 'skipped')),
  last_error text,
  notify_on_complete boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_bot_schedules_due
  ON bot_schedules (next_run_at ASC)
  WHERE enabled = true AND deleted_at IS NULL AND next_run_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bot_schedules_room
  ON bot_schedules (room_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- ============================================================================
-- 9. 기존 assistant_threads · assistant_messages · assistant_approvals 무손실 이관
-- ============================================================================
DO $$
DECLARE
  pair_rec RECORD;
  thread_rec RECORD;
  msg_rec RECORD;
  app_rec RECORD;
  v_room_id uuid;
  v_direct_key text;
  v_seq integer;
  v_thread_idx integer;
  v_last_preview text;
  v_last_at timestamptz;
BEGIN
  FOR pair_rec IN
    SELECT DISTINCT
      t.owner_user_id,
      t.profile_id,
      p.name AS bot_name,
      p.scope AS bot_scope,
      p.is_default AS bot_is_default,
      MIN(t.created_at) AS first_created_at,
      MAX(t.last_message_at) AS max_last_message_at
    FROM assistant_threads t
    JOIN assistant_profiles p ON p.id = t.profile_id
    WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL
    GROUP BY t.owner_user_id, t.profile_id, p.name, p.scope, p.is_default
  LOOP
    v_direct_key := 'bot_dm:' || pair_rec.owner_user_id::text || ':' || pair_rec.profile_id::text;

    SELECT id INTO v_room_id
    FROM chat_rooms
    WHERE direct_key = v_direct_key AND archived_at IS NULL
    LIMIT 1;

    IF v_room_id IS NULL THEN
      v_room_id := gen_random_uuid();
      INSERT INTO chat_rooms (
        id, kind, direct_key, name, description,
        created_by_user_id, primary_bot_id,
        last_seq, context_reset_seq, last_message_at, created_at, updated_at
      ) VALUES (
        v_room_id, 'bot_dm', v_direct_key, pair_rec.bot_name, '',
        pair_rec.owner_user_id, pair_rec.profile_id,
        0, 0, pair_rec.max_last_message_at, pair_rec.first_created_at, pair_rec.max_last_message_at
      );

      INSERT INTO chat_room_members (
        id, room_id, member_type, user_id, bot_id, role, last_read_seq, pinned, muted, joined_at
      ) VALUES (
        gen_random_uuid(), v_room_id, 'user', pair_rec.owner_user_id, NULL, 'owner', 0,
        (pair_rec.bot_scope = 'personal' AND pair_rec.bot_is_default), false, pair_rec.first_created_at
      ) ON CONFLICT DO NOTHING;

      INSERT INTO chat_room_members (
        id, room_id, member_type, user_id, bot_id, role, last_read_seq, pinned, muted, joined_at
      ) VALUES (
        gen_random_uuid(), v_room_id, 'bot', NULL, pair_rec.profile_id, 'member', 0,
        false, false, pair_rec.first_created_at
      ) ON CONFLICT DO NOTHING;

      v_seq := 0;
      v_thread_idx := 0;
      v_last_preview := '';
      v_last_at := pair_rec.first_created_at;

      FOR thread_rec IN
        SELECT id, title, created_at
        FROM assistant_threads
        WHERE owner_user_id = pair_rec.owner_user_id
          AND profile_id = pair_rec.profile_id
          AND deleted_at IS NULL
        ORDER BY created_at ASC
      LOOP
        IF v_thread_idx > 0 THEN
          v_seq := v_seq + 1;
          INSERT INTO chat_messages (
            id, room_id, seq, sender_type, message_kind, body_text, created_at
          ) VALUES (
            gen_random_uuid(), v_room_id, v_seq, 'system', 'context_reset',
            '이전 대화 스레드(' || COALESCE(NULLIF(thread_rec.title, ''), '대화') || ')에서 이어졌습니다.',
            thread_rec.created_at
          );
        END IF;

        FOR msg_rec IN
          SELECT id, role, content, tool_calls, model_used, created_at
          FROM assistant_messages
          WHERE thread_id = thread_rec.id
          ORDER BY seq ASC
        LOOP
          v_seq := v_seq + 1;
          INSERT INTO chat_messages (
            id, room_id, seq, sender_type, sender_user_id, sender_bot_id,
            message_kind, body_text, tool_calls_json, model_used, created_at
          ) VALUES (
            msg_rec.id,
            v_room_id,
            v_seq,
            CASE WHEN msg_rec.role = 'user' THEN 'user' ELSE 'bot' END,
            CASE WHEN msg_rec.role = 'user' THEN pair_rec.owner_user_id ELSE NULL END,
            CASE WHEN msg_rec.role = 'assistant' THEN pair_rec.profile_id ELSE NULL END,
            'text',
            COALESCE(msg_rec.content, ''),
            COALESCE(msg_rec.tool_calls, '[]'::jsonb),
            msg_rec.model_used,
            msg_rec.created_at
          ) ON CONFLICT (id) DO NOTHING;

          v_last_preview := LEFT(REGEXP_REPLACE(COALESCE(msg_rec.content, ''), '\s+', ' ', 'g'), 140);
          v_last_at := msg_rec.created_at;
        END LOOP;

        FOR app_rec IN
          SELECT id, message_id, tool_name, title, summary, tool_args, status, result_summary, decided_at, created_at
          FROM assistant_approvals
          WHERE thread_id = thread_rec.id
        LOOP
          INSERT INTO chat_approvals (
            id, room_id, message_id, bot_id, requested_by_user_id, decided_by_user_id,
            tool_name, title, summary, tool_args, status, result_summary, decided_at, created_at
          ) VALUES (
            app_rec.id,
            v_room_id,
            app_rec.message_id,
            pair_rec.profile_id,
            pair_rec.owner_user_id,
            CASE WHEN app_rec.decided_at IS NOT NULL THEN pair_rec.owner_user_id ELSE NULL END,
            app_rec.tool_name,
            app_rec.title,
            app_rec.summary,
            COALESCE(app_rec.tool_args, '{}'::jsonb),
            app_rec.status,
            app_rec.result_summary,
            app_rec.decided_at,
            app_rec.created_at
          ) ON CONFLICT (id) DO NOTHING;
        END LOOP;

        v_thread_idx := v_thread_idx + 1;
      END LOOP;

      UPDATE chat_rooms
      SET last_seq = v_seq,
          last_message_preview = v_last_preview,
          last_message_at = v_last_at,
          updated_at = v_last_at
      WHERE id = v_room_id;

      UPDATE chat_room_members
      SET last_read_seq = v_seq
      WHERE room_id = v_room_id AND member_type = 'user' AND user_id = pair_rec.owner_user_id;
    END IF;
  END LOOP;
END $$;
