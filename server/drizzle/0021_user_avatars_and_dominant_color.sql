-- 사용자(Bite Crew / 업로드 사진) 및 에이전트(Glyph Crew / 업로드 사진) 아바타 확장
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS avatar_member text,
  ADD COLUMN IF NOT EXISTS avatar_style text NOT NULL DEFAULT '3d',
  ADD COLUMN IF NOT EXISTS avatar_bg_color text,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS avatar_dominant_color text;

ALTER TABLE assistant_profiles
  ADD COLUMN IF NOT EXISTS avatar_style text NOT NULL DEFAULT '3d',
  ADD COLUMN IF NOT EXISTS avatar_dominant_color text;
