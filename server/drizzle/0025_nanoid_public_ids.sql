-- NanoID 12자리 Base62(0-9A-Za-z) 외부 노출용 public_id 도입 (A안, 멱등)
-- 내부 PK(id uuid)와 FK·기존 고정 시드 UUID는 변경하지 않고 외부 식별자 컬럼만 추가합니다.
-- pgcrypto 확장에 의존하지 않도록 PostgreSQL 기본 CSPRNG(gen_random_uuid)와 rejection sampling을 사용합니다.

ALTER TABLE users ADD COLUMN IF NOT EXISTS public_id text;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS public_id text;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS public_id text;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS public_id text;
ALTER TABLE chat_rooms ADD COLUMN IF NOT EXISTS public_id text;
ALTER TABLE assistant_profiles ADD COLUMN IF NOT EXISTS public_id text;

-- SQL UNIQUE 인덱스는 다중 NULL을 허용하므로 백필 전에 생성해 충돌 재시도 및 동시 삽입 보호를 보장합니다.
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_public_id ON users (public_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teams_public_id ON teams (public_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_public_id ON roles (public_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_projects_public_id ON projects (public_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_rooms_public_id ON chat_rooms (public_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_assistant_profiles_public_id ON assistant_profiles (public_id);

DO $$
DECLARE
  v_alphabet CONSTANT text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  -- UUIDv4의 버전 바이트(6)와 variant 바이트(8)를 제외해 14바이트의 균등 난수만 추출합니다.
  v_random_offsets CONSTANT int[] := ARRAY[0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14, 15];
  v_tables CONSTANT text[] := ARRAY[
    'users',
    'teams',
    'roles',
    'projects',
    'chat_rooms',
    'assistant_profiles'
  ];
  v_table text;
  v_row_id uuid;
  v_candidate text;
  v_buf bytea;
  v_offset int;
  v_byte int;
  v_attempt int;
  v_updated boolean;
  v_exists boolean;
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    FOR v_row_id IN EXECUTE format('SELECT id FROM %I WHERE public_id IS NULL', v_table) LOOP
      v_updated := false;
      FOR v_attempt IN 1..10 LOOP
        v_candidate := '';
        WHILE length(v_candidate) < 12 LOOP
          v_buf := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
          FOREACH v_offset IN ARRAY v_random_offsets LOOP
            v_byte := get_byte(v_buf, v_offset);
            -- 248(= 62 * 4) 이상은 버려 모듈러 편향을 제거합니다.
            IF v_byte < 248 THEN
              v_candidate := v_candidate || substr(v_alphabet, (v_byte % 62) + 1, 1);
              EXIT WHEN length(v_candidate) = 12;
            END IF;
          END LOOP;
        END LOOP;

        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE public_id = $1)', v_table)
          INTO v_exists
          USING v_candidate;

        IF v_exists THEN
          CONTINUE;
        END IF;

        BEGIN
          EXECUTE format(
            'UPDATE %I SET public_id = $1 WHERE id = $2 AND public_id IS NULL',
            v_table
          ) USING v_candidate, v_row_id;
          v_updated := true;
          EXIT;
        EXCEPTION
          WHEN unique_violation THEN
            -- 드문 난수 충돌 또는 동시 삽입 충돌 시 새 후보로 재시도합니다.
            CONTINUE;
        END;
      END LOOP;

      IF NOT v_updated THEN
        RAISE EXCEPTION '테이블 % 행(%)의 public_id 생성에 10회 연속 실패했습니다.', v_table, v_row_id;
      END IF;
    END LOOP;
  END LOOP;
END $$;

ALTER TABLE users ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE teams ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE roles ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE projects ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE chat_rooms ALTER COLUMN public_id SET NOT NULL;
ALTER TABLE assistant_profiles ALTER COLUMN public_id SET NOT NULL;
