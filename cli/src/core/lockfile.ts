import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { runGit } from "../infra/git.js";
import { normalizeServerUrl } from "../infra/profiles.js";
import { FellowCliError } from "./errors.js";

export const ALL_ADAPTER_TARGETS = [
  "antigravity",
  "claude",
  "cursor",
  "codex",
  "mcp",
] as const;

export const adapterTargetSchema = z.enum(ALL_ADAPTER_TARGETS);
export type AdapterTarget = z.infer<typeof adapterTargetSchema>;

export const fellowLockFileEntrySchema = z.object({
  path: z.string().min(1),
  sha256: z.string().min(8),
  executable: z.boolean().optional(),
  isBinary: z.boolean().optional(),
});

export const fellowLockEntrySchema = z.object({
  canonicalKey: z.string().min(3),
  itemType: z.enum(["guide", "skill", "mcp"]),
  deliveryHint: z.enum(["skill", "agents_routed"]).optional(),
  slug: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  version: z.string().min(1),
  targetPath: z.string().min(1),
  baseHash: z.string().min(8),
  mode: z.enum(["tracked", "frozen"]).default("tracked"),
  syncedAt: z.string().min(1),
  files: z.array(fellowLockFileEntrySchema).default([]),
});

export const fellowLockfileSchema = z.object({
  schemaVersion: z.literal(1),
  serverUrl: z.string().min(1).optional(),
  project: z.string().min(1).optional(),
  targets: z.array(adapterTargetSchema).default([...ALL_ADAPTER_TARGETS]),
  entries: z.record(z.string(), fellowLockEntrySchema).default({}),
  updatedAt: z.string().min(1),
});

export type FellowLockFileEntry = z.infer<typeof fellowLockFileEntrySchema>;
export type FellowLockEntry = z.infer<typeof fellowLockEntrySchema>;
export type FellowLockfile = z.infer<typeof fellowLockfileSchema>;

export const LOCKFILE_RELATIVE_PATH = ".fellow/lock.json";

export function getLockfilePath(projectRoot: string): string {
  return path.join(projectRoot, ".fellow", "lock.json");
}

/**
 * Git 저장소 루트를 우선 사용하고, Git 외부에서는 `.fellow/lock.json`을 상위로 탐색합니다.
 */
export function resolveProjectRoot(cwd: string = process.cwd()): string {
  const gitRes = runGit(["rev-parse", "--show-toplevel"], cwd);
  if (gitRes.status === 0 && gitRes.stdout.trim()) {
    return path.resolve(gitRes.stdout.trim());
  }
  const found = findLockfileUpwards(cwd);
  if (found) {
    return found.root;
  }
  return path.resolve(cwd);
}

export function loadLockfile(projectRoot: string): FellowLockfile | null {
  const lockPath = getLockfilePath(projectRoot);
  if (!existsSync(lockPath)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(lockPath, "utf8"));
  } catch (err) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `락파일 JSON 파싱에 실패했습니다: ${lockPath}`,
      { cause: err },
    );
  }
  const result = fellowLockfileSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new FellowCliError("E_VALIDATION_FAILED", `.fellow/lock.json 형식 오류: ${issues}`);
  }
  return result.data;
}

/**
 * 현재 디렉터리부터 상위로 `.fellow/lock.json`을 탐색해 프로젝트 서버 URL 자동 감지에 사용합니다.
 */
export function findLockfileUpwards(
  startDir: string = process.cwd(),
): { root: string; lockfile: FellowLockfile } | null {
  let current = path.resolve(startDir);
  while (true) {
    const lockPath = getLockfilePath(current);
    if (existsSync(lockPath)) {
      const lockfile = loadLockfile(current);
      if (lockfile) {
        return { root: current, lockfile };
      }
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function saveLockfile(projectRoot: string, lockfile: FellowLockfile): string {
  const validated = fellowLockfileSchema.parse({
    ...lockfile,
    serverUrl: lockfile.serverUrl ? normalizeServerUrl(lockfile.serverUrl) : undefined,
    updatedAt: lockfile.updatedAt || new Date().toISOString(),
  });
  const lockPath = getLockfilePath(projectRoot);
  mkdirSync(path.dirname(lockPath), { recursive: true });
  writeFileSync(lockPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  return lockPath;
}

function readLegacyProjectSlug(projectRoot: string): string | null {
  const candidates = [
    ".fellow-project.json",
    ".cowork-project.json",
    ".den-project.json",
    ".agents/context.lock.json",
  ];
  for (const rel of candidates) {
    const full = path.join(projectRoot, rel);
    if (!existsSync(full)) continue;
    try {
      const raw = JSON.parse(readFileSync(full, "utf8")) as Record<string, unknown>;
      if (typeof raw.project === "string" && raw.project.trim()) {
        return raw.project.trim();
      }
      if (typeof raw.projectSlug === "string" && raw.projectSlug.trim()) {
        return raw.projectSlug.trim();
      }
    } catch {
      // 손상된 레거시 표식 파일은 무시하고 다음 후보를 확인합니다.
    }
  }
  return null;
}

export function detectProjectSlug(projectRoot: string, explicitProject?: string): string | null {
  if (explicitProject?.trim()) {
    return explicitProject.trim();
  }
  const envProject = process.env.FELLOW_PROJECT?.trim();
  if (envProject) {
    return envProject;
  }
  const lockfile = loadLockfile(projectRoot);
  if (lockfile?.project?.trim()) {
    return lockfile.project.trim();
  }
  return readLegacyProjectSlug(projectRoot);
}

export function parseTargetsOption(
  raw?: string,
  fallback: readonly AdapterTarget[] = ALL_ADAPTER_TARGETS,
): AdapterTarget[] {
  if (!raw?.trim()) {
    return [...fallback];
  }
  const tokens = raw
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    throw new FellowCliError("E_VALIDATION_FAILED", "--targets 값이 비어 있습니다.");
  }

  const seen = new Set<AdapterTarget>();
  const resolved: AdapterTarget[] = [];
  for (const token of tokens) {
    const parsed = adapterTargetSchema.safeParse(token);
    if (!parsed.success) {
      throw new FellowCliError(
        "E_VALIDATION_FAILED",
        `지원하지 않는 어댑터 타깃입니다: '${token}'.`,
        { hint: `허용 값: ${ALL_ADAPTER_TARGETS.join(", ")}` },
      );
    }
    if (!seen.has(parsed.data)) {
      seen.add(parsed.data);
      resolved.push(parsed.data);
    }
  }
  return resolved;
}

export function normalizeCanonicalKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.toLowerCase().startsWith("rule.")) {
    return `guide.${trimmed.slice(5)}`;
  }
  return trimmed;
}

export function splitCanonicalKey(rawKey: string): {
  itemType: "guide" | "skill" | "mcp" | "bundle" | "app";
  slug: string;
  canonicalKey: string;
} {
  const normalized = normalizeCanonicalKey(rawKey);
  const dotIdx = normalized.indexOf(".");
  if (dotIdx <= 0 || dotIdx === normalized.length - 1) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `카탈로그 키 형식이 올바르지 않습니다: '${rawKey}'.`,
      { hint: "예: skill.demo, rule.backend-nestjs, guide.server-nestjs, mcp.github, bundle.core" },
    );
  }
  const prefix = normalized.slice(0, dotIdx).toLowerCase();
  const slug = normalized.slice(dotIdx + 1).trim().toLowerCase();
  if (
    prefix !== "guide" &&
    prefix !== "skill" &&
    prefix !== "mcp" &&
    prefix !== "bundle" &&
    prefix !== "app"
  ) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `지원하지 않는 자산 유형 접두사입니다: '${prefix}'.`,
      { hint: "허용 접두사: skill, rule, guide, mcp, bundle, app" },
    );
  }
  return {
    itemType: prefix,
    slug,
    canonicalKey: `${prefix}.${slug}`,
  };
}
