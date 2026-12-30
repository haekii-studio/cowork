-- 인앱이 선언한 기기 권한(마이크). 기존 앱은 빈 배열이므로 어떤 기기 권한도 위임받지 않습니다.
ALTER TABLE app_manifests
  ADD COLUMN IF NOT EXISTS browser_permissions text[] NOT NULL DEFAULT '{}';
