import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";

export const SourceEntrySchema = z.object({
  id: z.string().min(1),
  repo: z.string().min(1),
  ref: z.string().min(1).optional(),
});

export const HooksConfigSchema = z.object({
  mode: z.enum(["lefthook", "githooks"]),
});

export const FellowConfigSchema = z.object({
  version: z.literal(1),
  profile: z.string().min(1).optional(),
  serverUrl: z.string().url().optional(),
  sources: z.array(SourceEntrySchema).default([]),
  uses: z.array(z.string().min(1)).default([]),
  localOverrides: z.array(z.string().min(1)).optional(),
  hooks: HooksConfigSchema.optional(),
});

export type SourceEntry = z.infer<typeof SourceEntrySchema>;
export type FellowConfig = z.infer<typeof FellowConfigSchema>;

export const DEFAULT_PACK_REF = "builtin:spec-and-decision";

export function getConfigFilePath(repoRoot: string): string {
  return path.join(repoRoot, ".fellow", "config.yml");
}

function createDefaultConfig(opts?: {
  serverUrl?: string;
  profile?: string;
  pack?: string;
  hooksMode?: "lefthook" | "githooks";
}): FellowConfig {
  const config: FellowConfig = {
    version: 1,
    sources: [],
    uses: [opts?.pack ?? DEFAULT_PACK_REF],
    localOverrides: [],
  };
  if (opts?.profile) config.profile = opts.profile;
  if (opts?.serverUrl) config.serverUrl = opts.serverUrl;
  if (opts?.hooksMode) config.hooks = { mode: opts.hooksMode };
  return config;
}

/**
 * 저장소 `.fellow/config.yml`을 읽어 검증한다.
 * 파일이 없으면 기본 설정 객체를 반환한다.
 */
export function loadFellowConfig(repoRoot: string): FellowConfig {
  const configPath = getConfigFilePath(repoRoot);
  if (!fs.existsSync(configPath)) {
    return createDefaultConfig();
  }

  const rawText = fs.readFileSync(configPath, "utf8");
  const parsed = parseYaml(rawText);
  if (parsed === null || parsed === undefined) {
    return createDefaultConfig();
  }

  const result = FellowConfigSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new Error(`.fellow/config.yml 검증 실패: ${issues}`);
  }
  return result.data;
}

/**
 * 기본 `.fellow/config.yml`을 생성한다. 이미 존재하면 덮어쓰지 않는다.
 */
export function writeDefaultFellowConfig(
  repoRoot: string,
  opts?: {
    serverUrl?: string;
    profile?: string;
    pack?: string;
    hooksMode?: "lefthook" | "githooks";
  },
): { path: string; created: boolean } {
  const configPath = getConfigFilePath(repoRoot);
  if (fs.existsSync(configPath)) {
    return { path: configPath, created: false };
  }

  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const config = createDefaultConfig(opts);
  const content = stringifyYaml(config);
  fs.writeFileSync(configPath, content, "utf8");
  return { path: configPath, created: true };
}
