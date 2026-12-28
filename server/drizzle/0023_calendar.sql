-- ADR-0015: 4단계 통합 캘린더 바운디드 컨텍스트 테이블 및 인덱스 (멱등)

CREATE TABLE IF NOT EXISTS calendars (
  id uuid PRIMARY KEY,
  scope_type text NOT NULL CHECK (scope_type IN ('workspace', 'team', 'personal', 'external')),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  color_token text NOT NULL DEFAULT 'primary'
    CHECK (color_token IN ('primary', 'info', 'warning', 'success', 'danger', 'neutral')),
  owner_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  team_id uuid REFERENCES teams(id) ON DELETE CASCADE,
  source_app_slug text,
  is_default boolean NOT NULL DEFAULT false,
  is_read_only boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_calendars_source_app_slug
  ON calendars (source_app_slug)
  WHERE source_app_slug IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_calendars_team_active
  ON calendars (team_id)
  WHERE scope_type = 'team' AND team_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_calendars_personal_default
  ON calendars (owner_user_id)
  WHERE scope_type = 'personal' AND is_default = true AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_calendars_workspace_default
  ON calendars (scope_type)
  WHERE scope_type = 'workspace' AND is_default = true AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_calendars_owner_active
  ON calendars (owner_user_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS calendar_events (
  id uuid PRIMARY KEY,
  calendar_id uuid NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  external_id text,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  all_day boolean NOT NULL DEFAULT false,
  timezone text NOT NULL DEFAULT 'Asia/Seoul',
  rrule text,
  exdates_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  color_token text
    CHECK (color_token IS NULL OR color_token IN ('primary', 'info', 'warning', 'success', 'danger', 'neutral')),
  visibility text NOT NULL DEFAULT 'default'
    CHECK (visibility IN ('default', 'public', 'private')),
  source_app_slug text,
  deep_link_path text,
  target_user_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_team_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_read_only boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CHECK (ends_at >= starts_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_calendar_events_cal_external
  ON calendar_events (calendar_id, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_calendar_events_calendar_range
  ON calendar_events (calendar_id, starts_at, ends_at)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_calendar_events_rrule
  ON calendar_events (calendar_id, starts_at)
  WHERE rrule IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS calendar_event_attendees (
  event_id uuid NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'needs_action'
    CHECK (status IN ('accepted', 'declined', 'tentative', 'needs_action')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_calendar_event_attendees_user
  ON calendar_event_attendees (user_id);

CREATE TABLE IF NOT EXISTS calendar_layer_prefs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  layer_key text NOT NULL,
  visible boolean NOT NULL DEFAULT true,
  color_token text
    CHECK (color_token IS NULL OR color_token IN ('primary', 'info', 'warning', 'success', 'danger', 'neutral')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, layer_key)
);
