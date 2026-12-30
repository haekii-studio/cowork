-- Web Push(VAPID) 설정 싱글톤 및 범용 푸시 구독(Web Push · 추후 Capacitor FCM/APNs 호환) 테이블

CREATE TABLE IF NOT EXISTS workspace_push_config (
  id text PRIMARY KEY DEFAULT 'default',
  vapid_public_key text NOT NULL,
  vapid_private_key_encrypted text NOT NULL,
  vapid_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid NULL REFERENCES user_sessions(id) ON DELETE SET NULL,
  provider text NOT NULL DEFAULT 'web_push' CHECK (provider IN ('web_push', 'fcm', 'apns')),
  endpoint text NOT NULL UNIQUE,
  p256dh text NULL,
  auth text NULL,
  device_label text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
  failure_count integer NOT NULL DEFAULT 0,
  last_error text NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_pushed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_status
  ON push_subscriptions (user_id, status);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_session_id
  ON push_subscriptions (session_id);
