import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Codex 다중 계정 분리를 위한 Shadow Home 레이아웃 구성기입니다.
 * `auth.json`, `auth.lock`, `models_cache*.json`은 계정별로 독립 유지하고,
 * 나머지 공유 항목(`sessions`, `skills`, `plugins`, `cache`, `config.toml` 등)은
 * 링크(Windows 디렉토리 junction · 파일 symlink→hardlink→copy 폴백)로 연결합니다.
 */
const PRIVATE_ENTRY_NAMES = new Set(["auth.json", "auth.lock", "models_cache.json"]);
const PARTITIONED_MODELS_CACHE_PATTERN = /^models_cache\.[^.]+\.json$/;
const SKIPPED_LOCAL_ENTRIES = new Set(["log", "memories", "tmp", ".DS_Store"]);

export function isCodexPrivateEntry(entryName: string): boolean {
  return PRIVATE_ENTRY_NAMES.has(entryName) || PARTITIONED_MODELS_CACHE_PATTERN.test(entryName);
}

export interface CodexHomeLayout {
  mode: "direct" | "shadow";
  sharedHomePath: string;
  effectiveHomePath: string;
}

export function resolveHomeDir(raw: string, fallbackSubdir: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return path.resolve(path.join(os.homedir(), fallbackSubdir));
  }
  if (trimmed === "~") {
    return path.resolve(os.homedir());
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.resolve(path.join(os.homedir(), trimmed.slice(2)));
  }
  return path.resolve(trimmed);
}

export function ensureCodexShadowHome(options: {
  homePath?: string;
  shadowHomePath?: string;
  platform?: NodeJS.Platform;
}): CodexHomeLayout {
  const platform = options.platform ?? process.platform;
  const sharedHomePath = resolveHomeDir(options.homePath ?? "", ".codex");
  const rawShadow = (options.shadowHomePath ?? "").trim();

  if (!rawShadow) {
    return {
      mode: "direct",
      sharedHomePath,
      effectiveHomePath: sharedHomePath,
    };
  }

  const effectiveHomePath = resolveHomeDir(rawShadow, ".codex");
  const samePath =
    platform === "win32"
      ? sharedHomePath.toLowerCase() === effectiveHomePath.toLowerCase()
      : sharedHomePath === effectiveHomePath;

  if (samePath) {
    throw new Error(
      `Codex Shadow Home 경로('${effectiveHomePath}')는 공유 홈 경로('${sharedHomePath}')와 달라야 합니다.`,
    );
  }

  fs.mkdirSync(effectiveHomePath, { recursive: true });

  // 개인 인증/캐시 파일이 실수로 심링크로 남아 있으면 독립 격리가 깨지므로 차단합니다.
  for (const existing of fs.readdirSync(effectiveHomePath)) {
    if (!isCodexPrivateEntry(existing)) continue;
    const full = path.join(effectiveHomePath, existing);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(full);
    }
  }

  if (!fs.existsSync(sharedHomePath)) {
    return { mode: "shadow", sharedHomePath, effectiveHomePath };
  }

  const entries = fs.readdirSync(sharedHomePath, { withFileTypes: true });
  for (const entry of entries) {
    if (isCodexPrivateEntry(entry.name) || SKIPPED_LOCAL_ENTRIES.has(entry.name)) {
      continue;
    }
    const sourcePath = path.join(sharedHomePath, entry.name);
    const targetPath = path.join(effectiveHomePath, entry.name);

    if (fs.existsSync(targetPath)) {
      continue;
    }

    if (entry.isDirectory()) {
      try {
        fs.symlinkSync(sourcePath, targetPath, platform === "win32" ? "junction" : "dir");
      } catch {
        // 권한 제한 등으로 junction/symlink가 실패하면 최소 디렉토리를 만들어 진행합니다.
        fs.mkdirSync(targetPath, { recursive: true });
      }
      continue;
    }

    if (entry.isFile()) {
      linkOrCopyFile(sourcePath, targetPath);
    }
  }

  return { mode: "shadow", sharedHomePath, effectiveHomePath };
}

function linkOrCopyFile(sourcePath: string, targetPath: string): void {
  try {
    fs.symlinkSync(sourcePath, targetPath, "file");
    return;
  } catch {
    // Windows 일반 사용자 권한에서는 symlink가 거부될 수 있어 hardlink → copy 순으로 폴백합니다.
  }
  try {
    fs.linkSync(sourcePath, targetPath);
    return;
  } catch {
    // 다른 볼륨이면 hardlink가 실패하므로 마지막으로 복사합니다.
  }
  fs.copyFileSync(sourcePath, targetPath);
}
