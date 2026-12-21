import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

// server/.env 우선, 없으면 모노레포 루트 ../.env 로드
for (const candidate of [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../.env"),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DEN_PUBLIC_URL: z.string().url().default("http://localhost:3000"),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://den:den_dev_password_change_me@localhost:5432/den"),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default("dev-session-secret-change-me-at-least-32-chars"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(168),
  SESSION_COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  DEN_BOOTSTRAP_ADMIN_EMAIL: z.string().email().optional(),
  DEN_BOOTSTRAP_ADMIN_PASSWORD: z.string().min(8).optional(),
  DEN_BOOTSTRAP_ADMIN_NAME: z.string().min(1).default("Co-op Admin"),
  DEN_STATIC_DIR: z.string().optional(),
  DEN_SYNC_WORKDIR: z.string().default("./.den-sync-cache"),
  DEN_UPLOAD_DIR: z.string().default("./.den-uploads"),
  DEN_BLOB_DIR: z.string().default("./.den-blobs"),
  DEN_SECRET_KEY: z.string().min(16).optional(),
  DEN_LLM_PROVIDER: z
    .enum(["openai", "anthropic", "google", "openai_compatible"])
    .optional(),
  DEN_LLM_MODEL: z.string().min(1).optional(),
  DEN_LLM_API_KEY: z.string().min(1).optional(),
  DEN_LLM_BASE_URL: z.string().url().optional(),
});

/**
 * 리브랜딩(Den → Co-op) 호환 환경 변수 별칭 매핑.
 * COOP_* 값이 비어 있지 않으면 우선 적용하고, 없으면 기존 DEN_* 값으로 폴백합니다.
 */
const COOP_TO_LEGACY_ENV_ALIASES: ReadonlyArray<readonly [string, keyof z.input<typeof envSchema>]> = [
  ["COOP_PUBLIC_URL", "DEN_PUBLIC_URL"],
  ["COOP_BOOTSTRAP_ADMIN_EMAIL", "DEN_BOOTSTRAP_ADMIN_EMAIL"],
  ["COOP_BOOTSTRAP_ADMIN_PASSWORD", "DEN_BOOTSTRAP_ADMIN_PASSWORD"],
  ["COOP_BOOTSTRAP_ADMIN_NAME", "DEN_BOOTSTRAP_ADMIN_NAME"],
  ["COOP_STATIC_DIR", "DEN_STATIC_DIR"],
  ["COOP_SYNC_WORKDIR", "DEN_SYNC_WORKDIR"],
  ["COOP_UPLOAD_DIR", "DEN_UPLOAD_DIR"],
  ["COOP_BLOB_DIR", "DEN_BLOB_DIR"],
  ["COOP_SECRET_KEY", "DEN_SECRET_KEY"],
  ["COOP_LLM_PROVIDER", "DEN_LLM_PROVIDER"],
  ["COOP_LLM_MODEL", "DEN_LLM_MODEL"],
  ["COOP_LLM_API_KEY", "DEN_LLM_API_KEY"],
  ["COOP_LLM_BASE_URL", "DEN_LLM_BASE_URL"],
];

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    // Docker Compose/.env에서 빈 문자열("")로 전달된 선택 환경 변수를 미설정(undefined)으로 정규화한다.
    const normalized: Record<string, string | undefined> = Object.fromEntries(
      Object.entries(process.env).map(([k, v]) => [k, v === "" ? undefined : v]),
    );
    for (const [coopKey, legacyKey] of COOP_TO_LEGACY_ENV_ALIASES) {
      if (normalized[coopKey] !== undefined) {
        normalized[legacyKey] = normalized[coopKey];
      }
    }
    cachedEnv = envSchema.parse(normalized);
  }
  return cachedEnv;
}

export function resetEnvCacheForTest(): void {
  cachedEnv = null;
}
