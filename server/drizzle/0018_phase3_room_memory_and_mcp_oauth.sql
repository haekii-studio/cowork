-- ============================================================================
-- Co-op Phase 3 (v0.3) — 방 공유 기억 격리 · 그룹 /명령 트리거 · Remote MCP OAuth 2.1 (Issue #3)
-- ============================================================================

-- 1. 대화방 공유 기억 격리 (개인·조직 기억과 room_id 기준으로 완전 분리)
ALTER TABLE assistant_memories
  ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES chat_rooms(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_assistant_memories_room_active
  ON assistant_memories (room_id, importance DESC, updated_at DESC)
  WHERE deleted_at IS NULL AND room_id IS NOT NULL;

-- 2. 봇 실행 트리거 유형에 그룹 슬래시 명령('command') 추가
ALTER TABLE chat_bot_runs
  DROP CONSTRAINT IF EXISTS chat_bot_runs_trigger_type_check;

ALTER TABLE chat_bot_runs
  ADD CONSTRAINT chat_bot_runs_trigger_type_check
  CHECK (trigger_type IN ('dm', 'mention', 'command', 'schedule'));

-- 3. Remote MCP OAuth 2.1 동적 클라이언트 등록(RFC 7591 DCR) 메타 컬럼 추가
ALTER TABLE oauth_clients
  ADD COLUMN IF NOT EXISTS token_endpoint_auth_method text NOT NULL DEFAULT 'client_secret_post',
  ADD COLUMN IF NOT EXISTS is_dynamic boolean NOT NULL DEFAULT false;

ALTER TABLE oauth_clients
  DROP CONSTRAINT IF EXISTS oauth_clients_token_endpoint_auth_method_check;

ALTER TABLE oauth_clients
  ADD CONSTRAINT oauth_clients_token_endpoint_auth_method_check
  CHECK (token_endpoint_auth_method IN ('none', 'client_secret_post', 'client_secret_basic'));
