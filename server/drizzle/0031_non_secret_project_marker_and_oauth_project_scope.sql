-- ADR-0023: 비밀 marker_token 컬럼 폐지 및 OAuth 2.1 프로젝트 범위 제한 추가
ALTER TABLE projects DROP COLUMN IF EXISTS marker_token;
ALTER TABLE oauth_grants ADD COLUMN IF NOT EXISTS allowed_project_ids uuid[];
