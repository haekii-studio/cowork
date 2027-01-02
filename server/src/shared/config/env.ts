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

function resolveDefaultDir(fellowDir: string, legacyDirs: ReadonlyArray<string>): string {
  // 기존 로컬 개발 환경의 데이터(.cowork-blobs, .den-blobs 등)를 보존하기 위해 신규 경로가 없고 레거시 경로만 있으면 순서대로 자동 폴백합니다.
  if (fs.existsSync(fellowDir)) {
    return fellowDir;
  }
  for (const legacyDir of legacyDirs) {
    if (fs.existsSync(legacyDir)) {
      return legacyDir;
    }
  }
  return fellowDir;
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  FELLOW_PUBLIC_URL: z.string().url().default("http://localhost:3000"),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://fellow:fellow_dev_password_change_me@localhost:5432/fellow"),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default("dev-session-secret-change-me-at-least-32-chars"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(168),
  SESSION_COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  FELLOW_BOOTSTRAP_ADMIN_EMAIL: z.string().email().optional(),
  FELLOW_BOOTSTRAP_ADMIN_PASSWORD: z.string().min(8).optional(),
  FELLOW_BOOTSTRAP_ADMIN_NAME: z.string().min(1).default("Fellow Admin"),
  FELLOW_STATIC_DIR: z.string().optional(),
  FELLOW_SYNC_WORKDIR: z.string().default("./.fellow-sync-cache"),
  FELLOW_UPLOAD_DIR: z.string().default("./.fellow-uploads"),
  FELLOW_BLOB_DIR: z.string().default("./.fellow-blobs"),
  // 미설정 또는 잘못된 값이어도 서버 부팅을 막지 않도록 문자열 그대로 받고 구독 단계에서 검증합니다.
  FELLOW_OFFICIAL_CATALOG_URL: z.string().optional(),
  FELLOW_SECRET_KEY: z.string().min(16).optional(),
  FELLOW_LLM_PROVIDER: z
    .enum(["openai", "anthropic", "google", "openai_compatible"])
    .optional(),
  FELLOW_LLM_MODEL: z.string().min(1).optional(),
  FELLOW_LLM_API_KEY: z.string().min(1).optional(),
  FELLOW_LLM_BASE_URL: z.string().url().optional(),
  // Web Push(VAPID) 설정. 미설정 시 서버가 최초 1회 자동 생성하여 암호화 저장합니다.
  FELLOW_VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  FELLOW_VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  FELLOW_VAPID_SUBJECT: z.string().min(1).optional(),
});

/**
 * 리브랜딩(Den → Co-op → Cowork → Fellow) 호환 환경 변수 4단 별칭 매핑.
 * FELLOW_* > COWORK_* > COOP_* > DEN_* 우선순위로 정규 키(FELLOW_*)에 매핑합니다.
 */
const LEGACY_TO_FELLOW_ENV_ALIASES: ReadonlyArray<
  readonly [keyof z.input<typeof envSchema>, readonly string[]]
> = [
  ["FELLOW_PUBLIC_URL", ["COWORK_PUBLIC_URL", "COOP_PUBLIC_URL", "DEN_PUBLIC_URL"]],
  [
    "FELLOW_BOOTSTRAP_ADMIN_EMAIL",
    ["COWORK_BOOTSTRAP_ADMIN_EMAIL", "COOP_BOOTSTRAP_ADMIN_EMAIL", "DEN_BOOTSTRAP_ADMIN_EMAIL"],
  ],
  [
    "FELLOW_BOOTSTRAP_ADMIN_PASSWORD",
    [
      "COWORK_BOOTSTRAP_ADMIN_PASSWORD",
      "COOP_BOOTSTRAP_ADMIN_PASSWORD",
      "DEN_BOOTSTRAP_ADMIN_PASSWORD",
    ],
  ],
  [
    "FELLOW_BOOTSTRAP_ADMIN_NAME",
    ["COWORK_BOOTSTRAP_ADMIN_NAME", "COOP_BOOTSTRAP_ADMIN_NAME", "DEN_BOOTSTRAP_ADMIN_NAME"],
  ],
  ["FELLOW_STATIC_DIR", ["COWORK_STATIC_DIR", "COOP_STATIC_DIR", "DEN_STATIC_DIR"]],
  ["FELLOW_SYNC_WORKDIR", ["COWORK_SYNC_WORKDIR", "COOP_SYNC_WORKDIR", "DEN_SYNC_WORKDIR"]],
  ["FELLOW_UPLOAD_DIR", ["COWORK_UPLOAD_DIR", "COOP_UPLOAD_DIR", "DEN_UPLOAD_DIR"]],
  ["FELLOW_BLOB_DIR", ["COWORK_BLOB_DIR", "COOP_BLOB_DIR", "DEN_BLOB_DIR"]],
  [
    "FELLOW_OFFICIAL_CATALOG_URL",
    ["COWORK_OFFICIAL_CATALOG_URL", "COOP_OFFICIAL_CATALOG_URL", "DEN_OFFICIAL_CATALOG_URL"],
  ],
  ["FELLOW_SECRET_KEY", ["COWORK_SECRET_KEY", "COOP_SECRET_KEY", "DEN_SECRET_KEY"]],
  ["FELLOW_LLM_PROVIDER", ["COWORK_LLM_PROVIDER", "COOP_LLM_PROVIDER", "DEN_LLM_PROVIDER"]],
  ["FELLOW_LLM_MODEL", ["COWORK_LLM_MODEL", "COOP_LLM_MODEL", "DEN_LLM_MODEL"]],
  ["FELLOW_LLM_API_KEY", ["COWORK_LLM_API_KEY", "COOP_LLM_API_KEY", "DEN_LLM_API_KEY"]],
  ["FELLOW_LLM_BASE_URL", ["COWORK_LLM_BASE_URL", "COOP_LLM_BASE_URL", "DEN_LLM_BASE_URL"]],
  [
    "FELLOW_VAPID_PUBLIC_KEY",
    ["COWORK_VAPID_PUBLIC_KEY", "COOP_VAPID_PUBLIC_KEY", "DEN_VAPID_PUBLIC_KEY"],
  ],
  [
    "FELLOW_VAPID_PRIVATE_KEY",
    ["COWORK_VAPID_PRIVATE_KEY", "COOP_VAPID_PRIVATE_KEY", "DEN_VAPID_PRIVATE_KEY"],
  ],
  ["FELLOW_VAPID_SUBJECT", ["COWORK_VAPID_SUBJECT", "COOP_VAPID_SUBJECT", "DEN_VAPID_SUBJECT"]],
];

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    // Docker Compose/.env에서 빈 문자열("")로 전달된 선택 환경 변수를 미설정(undefined)으로 정규화한다.
    const normalized: Record<string, string | undefined> = Object.fromEntries(
      Object.entries(process.env).map(([k, v]) => [k, v === "" ? undefined : v]),
    );
    for (const [canonicalKey, legacyKeys] of LEGACY_TO_FELLOW_ENV_ALIASES) {
      if (normalized[canonicalKey] === undefined) {
        for (const legacyKey of legacyKeys) {
          if (normalized[legacyKey] !== undefined) {
            normalized[canonicalKey] = normalized[legacyKey];
            break;
          }
        }
      }
    }
    if (normalized.FELLOW_SYNC_WORKDIR === undefined) {
      normalized.FELLOW_SYNC_WORKDIR = resolveDefaultDir("./.fellow-sync-cache", [
        "./.cowork-sync-cache",
        "./.den-sync-cache",
      ]);
    }
    if (normalized.FELLOW_UPLOAD_DIR === undefined) {
      normalized.FELLOW_UPLOAD_DIR = resolveDefaultDir("./.fellow-uploads", [
        "./.cowork-uploads",
        "./.den-uploads",
      ]);
    }
    if (normalized.FELLOW_BLOB_DIR === undefined) {
      normalized.FELLOW_BLOB_DIR = resolveDefaultDir("./.fellow-blobs", [
        "./.cowork-blobs",
        "./.den-blobs",
      ]);
    }
    if (
      normalized.DATABASE_URL === undefined &&
      (normalized.POSTGRES_USER ??
        normalized.POSTGRES_PASSWORD ??
        normalized.POSTGRES_DB ??
        normalized.POSTGRES_PORT) !== undefined
    ) {
      const pgUser = normalized.POSTGRES_USER ?? "fellow";
      const pgPass = normalized.POSTGRES_PASSWORD ?? "fellow_dev_password_change_me";
      const pgDb = normalized.POSTGRES_DB ?? "fellow";
      const pgPort = normalized.POSTGRES_PORT ?? "5432";
      normalized.DATABASE_URL = `postgresql://${encodeURIComponent(pgUser)}:${encodeURIComponent(pgPass)}@localhost:${pgPort}/${encodeURIComponent(pgDb)}`;
    }
    cachedEnv = envSchema.parse(normalized);
  }
  return cachedEnv;
}

export function resetEnvCacheForTest(): void {
  cachedEnv = null;
}

export function isSchedulerDisabled(): boolean {
  return (
    process.env.FELLOW_DISABLE_SCHEDULER === "1" ||
    process.env.COWORK_DISABLE_SCHEDULER === "1" ||
    process.env.COOP_DISABLE_SCHEDULER === "1" ||
    process.env.DEN_DISABLE_SCHEDULER === "1"
  );
}
