-- ADR-0020: 역량 기반 스킬 게이팅(requires_json) 컬럼 추가 및 기존 행 멱등 백필
-- 기적용 마이그레이션(0001..0028) 및 plugin_skills.runtime 컬럼은 하위 호환을 위해 보존합니다.

ALTER TABLE plugin_skills
  ADD COLUMN IF NOT EXISTS requires_json jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE plugin_skills
SET requires_json = CASE
  WHEN slug IN ('erd-to-ddd', 'lean-sdlc', 'agent-context', 'feedback', 'haekii-ui', 'haekii-ui-review')
    THEN '["none"]'::jsonb
  WHEN slug = 'git-and-release'
    THEN '["git"]'::jsonb
  WHEN slug = 'issue-management'
    THEN '["git", "bin:gh"]'::jsonb
  WHEN slug = 'cloudflare-site-connect'
    THEN '["mcp:cloudflare"]'::jsonb
  WHEN slug = 'server-nestjs'
    THEN '["filesystem"]'::jsonb
  WHEN slug = 'haekii-repo-setup'
    THEN '["filesystem", "git"]'::jsonb
  WHEN slug = 'vibe'
    THEN '["filesystem", "shell", "git"]'::jsonb
  WHEN runtime = 'workspace'
    THEN '["filesystem", "shell"]'::jsonb
  ELSE '["none"]'::jsonb
END
WHERE requires_json = '[]'::jsonb;
