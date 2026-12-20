-- 워크스페이스 SMTP 설정에 로그인 이메일 2단계 인증(2FA) 필수 여부 추가

ALTER TABLE workspace_smtp_settings
  ADD COLUMN IF NOT EXISTS require_email_mfa boolean NOT NULL DEFAULT false;
