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
  DEN_BOOTSTRAP_ADMIN_NAME: z.string().min(1).default("Den Admin"),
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

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    // Docker Compose/.env에서 빈 문자열("")로 전달된 선택 환경 변수를 미설정(undefined)으로 정규화한다.
    const normalized = Object.fromEntries(
      Object.entries(process.env).map(([k, v]) => [k, v === "" ? undefined : v]),
    );
    cachedEnv = envSchema.parse(normalized);
  }
  return cachedEnv;
}

export function resetEnvCacheForTest(): void {
  cachedEnv = null;
}
