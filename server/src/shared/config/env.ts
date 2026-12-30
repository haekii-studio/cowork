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

function resolveDefaultDir(coworkDir: string, legacyDir: string): string {
  // 기존 로컬 개발 환경의 데이터(.den-blobs 등)를 보존하기 위해 신규 경로가 없고 레거시 경로만 있으면 자동 폴백합니다.
  if (!fs.existsSync(coworkDir) && fs.existsSync(legacyDir)) {
    return legacyDir;
  }
  return coworkDir;
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  COWORK_PUBLIC_URL: z.string().url().default("http://localhost:3000"),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://cowork:cowork_dev_password_change_me@localhost:5432/cowork"),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default("dev-session-secret-change-me-at-least-32-chars"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(168),
  SESSION_COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  COWORK_BOOTSTRAP_ADMIN_EMAIL: z.string().email().optional(),
  COWORK_BOOTSTRAP_ADMIN_PASSWORD: z.string().min(8).optional(),
  COWORK_BOOTSTRAP_ADMIN_NAME: z.string().min(1).default("Cowork Admin"),
  COWORK_STATIC_DIR: z.string().optional(),
  COWORK_SYNC_WORKDIR: z.string().default("./.cowork-sync-cache"),
  COWORK_UPLOAD_DIR: z.string().default("./.cowork-uploads"),
  COWORK_BLOB_DIR: z.string().default("./.cowork-blobs"),
  // 미설정 또는 잘못된 값이어도 서버 부팅을 막지 않도록 문자열 그대로 받고 구독 단계에서 검증합니다.
  COWORK_OFFICIAL_CATALOG_URL: z.string().optional(),
  COWORK_SECRET_KEY: z.string().min(16).optional(),
  COWORK_LLM_PROVIDER: z
    .enum(["openai", "anthropic", "google", "openai_compatible"])
    .optional(),
  COWORK_LLM_MODEL: z.string().min(1).optional(),
  COWORK_LLM_API_KEY: z.string().min(1).optional(),
  COWORK_LLM_BASE_URL: z.string().url().optional(),
  // Web Push(VAPID) 설정. 미설정 시 서버가 최초 1회 자동 생성하여 암호화 저장합니다.
  COWORK_VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  COWORK_VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  COWORK_VAPID_SUBJECT: z.string().min(1).optional(),
});

/**
 * 리브랜딩(Den → Co-op → Cowork) 호환 환경 변수 3단 별칭 매핑.
 * COWORK_* > COOP_* > DEN_* 우선순위로 정규 키(COWORK_*)에 매핑합니다.
 */
const LEGACY_TO_COWORK_ENV_ALIASES: ReadonlyArray<
  readonly [keyof z.input<typeof envSchema>, readonly [string, string]]
> = [
  ["COWORK_PUBLIC_URL", ["COOP_PUBLIC_URL", "DEN_PUBLIC_URL"]],
  ["COWORK_BOOTSTRAP_ADMIN_EMAIL", ["COOP_BOOTSTRAP_ADMIN_EMAIL", "DEN_BOOTSTRAP_ADMIN_EMAIL"]],
  [
    "COWORK_BOOTSTRAP_ADMIN_PASSWORD",
    ["COOP_BOOTSTRAP_ADMIN_PASSWORD", "DEN_BOOTSTRAP_ADMIN_PASSWORD"],
  ],
  ["COWORK_BOOTSTRAP_ADMIN_NAME", ["COOP_BOOTSTRAP_ADMIN_NAME", "DEN_BOOTSTRAP_ADMIN_NAME"]],
  ["COWORK_STATIC_DIR", ["COOP_STATIC_DIR", "DEN_STATIC_DIR"]],
  ["COWORK_SYNC_WORKDIR", ["COOP_SYNC_WORKDIR", "DEN_SYNC_WORKDIR"]],
  ["COWORK_UPLOAD_DIR", ["COOP_UPLOAD_DIR", "DEN_UPLOAD_DIR"]],
  ["COWORK_BLOB_DIR", ["COOP_BLOB_DIR", "DEN_BLOB_DIR"]],
  ["COWORK_SECRET_KEY", ["COOP_SECRET_KEY", "DEN_SECRET_KEY"]],
  ["COWORK_LLM_PROVIDER", ["COOP_LLM_PROVIDER", "DEN_LLM_PROVIDER"]],
  ["COWORK_LLM_MODEL", ["COOP_LLM_MODEL", "DEN_LLM_MODEL"]],
  ["COWORK_LLM_API_KEY", ["COOP_LLM_API_KEY", "DEN_LLM_API_KEY"]],
  ["COWORK_LLM_BASE_URL", ["COOP_LLM_BASE_URL", "DEN_LLM_BASE_URL"]],
];

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    // Docker Compose/.env에서 빈 문자열("")로 전달된 선택 환경 변수를 미설정(undefined)으로 정규화한다.
    const normalized: Record<string, string | undefined> = Object.fromEntries(
      Object.entries(process.env).map(([k, v]) => [k, v === "" ? undefined : v]),
    );
    for (const [canonicalKey, [coopKey, denKey]] of LEGACY_TO_COWORK_ENV_ALIASES) {
      if (normalized[canonicalKey] === undefined) {
        normalized[canonicalKey] = normalized[coopKey] ?? normalized[denKey];
      }
    }
    if (normalized.COWORK_SYNC_WORKDIR === undefined) {
      normalized.COWORK_SYNC_WORKDIR = resolveDefaultDir("./.cowork-sync-cache", "./.den-sync-cache");
    }
    if (normalized.COWORK_UPLOAD_DIR === undefined) {
      normalized.COWORK_UPLOAD_DIR = resolveDefaultDir("./.cowork-uploads", "./.den-uploads");
    }
    if (normalized.COWORK_BLOB_DIR === undefined) {
      normalized.COWORK_BLOB_DIR = resolveDefaultDir("./.cowork-blobs", "./.den-blobs");
    }
    cachedEnv = envSchema.parse(normalized);
  }
  return cachedEnv;
}

export function resetEnvCacheForTest(): void {
  cachedEnv = null;
}
