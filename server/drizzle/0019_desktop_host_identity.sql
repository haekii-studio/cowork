-- 데스크톱 다중 호스트 사칭 방지를 위한 불변 인스턴스 식별자(host_id) 부여
ALTER TABLE workspace_branding
  ADD COLUMN IF NOT EXISTS host_id uuid NOT NULL DEFAULT gen_random_uuid();

INSERT INTO workspace_branding (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;
