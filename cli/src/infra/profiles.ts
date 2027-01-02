import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

const fellowProfileSchema = z.object({
  name: z.string().min(1),
  serverUrl: z.string().min(1),
  userEmail: z.string().optional(),
  clientId: z.string().optional(),
  updatedAt: z.string().min(1),
});

const profilesStoreSchema = z.object({
  defaultProfile: z.string().optional(),
  profiles: z.record(z.string(), fellowProfileSchema).default({}),
});

export type FellowProfile = z.infer<typeof fellowProfileSchema>;
export type ProfilesStore = z.infer<typeof profilesStoreSchema>;

export const DEFAULT_PROFILE_NAME = "default";

/**
 * Fellow CLI 설정 디렉터리 경로를 반환합니다.
 * 테스트 격리를 위해 FELLOW_CONFIG_DIR 환경변수를 최우선으로 사용합니다.
 */
export function getConfigDir(): string {
  const override = process.env.FELLOW_CONFIG_DIR?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(os.homedir(), ".fellow");
}

export function getProfilesPath(): string {
  return path.join(getConfigDir(), "profiles.json");
}

export function normalizeServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("서버 URL이 비어 있습니다.");
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("서버 URL은 http:// 또는 https:// 로 시작해야 합니다.");
  }
  // 끝 슬래시 제거
  return parsed.toString().replace(/\/+$/, "");
}

export function ensureConfigDir(subdir?: string): string {
  const base = getConfigDir();
  const target = subdir ? path.join(base, subdir) : base;
  mkdirSync(target, { recursive: true, mode: 0o700 });
  return target;
}

export function loadProfiles(): ProfilesStore {
  const filePath = getProfilesPath();
  if (!existsSync(filePath)) {
    return { profiles: {} };
  }
  const raw = readFileSync(filePath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  const result = profilesStoreSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`프로필 파일 형식이 올바르지 않습니다: ${filePath}`);
  }
  return result.data;
}

export function saveProfiles(store: ProfilesStore): void {
  ensureConfigDir();
  const filePath = getProfilesPath();
  const serialized = `${JSON.stringify(store, null, 2)}\n`;
  writeFileSync(filePath, serialized, { encoding: "utf8", mode: 0o600 });
}

export interface UpsertProfileInput {
  name: string;
  serverUrl: string;
  userEmail?: string;
  clientId?: string;
  setAsDefault?: boolean;
}

export function upsertProfile(input: UpsertProfileInput): FellowProfile {
  const name = input.name.trim();
  if (!name) {
    throw new Error("프로필 이름이 비어 있습니다.");
  }
  const store = loadProfiles();
  const existing = store.profiles[name];
  const profile: FellowProfile = {
    name,
    serverUrl: normalizeServerUrl(input.serverUrl),
    userEmail: input.userEmail ?? existing?.userEmail,
    clientId: input.clientId ?? existing?.clientId,
    updatedAt: new Date().toISOString(),
  };
  store.profiles[name] = profile;
  if (input.setAsDefault || !store.defaultProfile) {
    store.defaultProfile = name;
  }
  saveProfiles(store);
  return profile;
}

export function removeProfile(name: string): boolean {
  const target = name.trim();
  const store = loadProfiles();
  if (!(target in store.profiles)) {
    return false;
  }
  delete store.profiles[target];
  if (store.defaultProfile === target) {
    const remaining = Object.keys(store.profiles);
    store.defaultProfile = remaining[0];
  }
  saveProfiles(store);
  return true;
}

export function setDefaultProfile(name: string): FellowProfile {
  const target = name.trim();
  const store = loadProfiles();
  const profile = store.profiles[target];
  if (!profile) {
    throw new Error(
      `프로필 '${target}' 을(를) 찾을 수 없습니다. 'fellow profile list' 로 등록된 프로필을 확인하세요.`,
    );
  }
  store.defaultProfile = target;
  saveProfiles(store);
  return profile;
}

export function listProfiles(): { defaultProfile?: string; profiles: FellowProfile[] } {
  const store = loadProfiles();
  const profiles = Object.values(store.profiles).sort((a, b) => a.name.localeCompare(b.name));
  return {
    defaultProfile: store.defaultProfile,
    profiles,
  };
}

export function getActiveProfile(name?: string): FellowProfile | null {
  const store = loadProfiles();
  const requested = name?.trim() || process.env.FELLOW_PROFILE?.trim() || store.defaultProfile;
  if (!requested) {
    const firstKey = Object.keys(store.profiles)[0];
    return firstKey ? (store.profiles[firstKey] ?? null) : null;
  }
  return store.profiles[requested] ?? null;
}
