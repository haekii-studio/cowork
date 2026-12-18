-- 워크스페이스 브랜딩 (이름 · 부제 · 테마 색상 · 커스텀 로고/파비콘/PWA 아이콘 세트)
CREATE TABLE IF NOT EXISTS workspace_branding (
  id text PRIMARY KEY,
  name text NOT NULL DEFAULT 'Den',
  tagline text NOT NULL DEFAULT 'AI 회사 본부 · 온톨로지 · 마켓스토어',
  theme_color text NOT NULL DEFAULT '#111318',
  logo_version integer NOT NULL DEFAULT 0,
  logo_file text,
  favicon_file text,
  apple_touch_icon_file text,
  icon_192_file text,
  icon_512_file text,
  updated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
