import fs from "node:fs";
import path from "node:path";

const WINDOWS_SHIM_EXTENSIONS = new Set([".cmd", ".bat", ".ps1"]);

function isExistingFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function getEnvValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  platform: NodeJS.Platform,
): string | undefined {
  if (platform !== "win32") {
    return env[name];
  }
  const upper = name.toUpperCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() === upper) {
      return v;
    }
  }
  return undefined;
}

/**
 * 실행 파일명 또는 절대 경로를 현재 OS의 `PATH`/`PATHEXT` 규칙으로 해석합니다.
 */
export function resolveExecutablePath(
  binaryPath: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (filePath: string) => boolean = isExistingFile,
): string | null {
  const trimmed = binaryPath.trim();
  if (!trimmed) return null;

  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const hasDirSeparator =
    trimmed.includes("/") || (platform === "win32" && trimmed.includes("\\"));
  const isAbsolute = pathApi.isAbsolute(trimmed);

  const extensions =
    platform === "win32"
      ? (getEnvValue(env, "PATHEXT", platform) || ".EXE;.CMD;.BAT;.PS1;.COM")
          .split(";")
          .map((ext) => ext.trim())
          .filter(Boolean)
      : [""];

  const checkWithExtensions = (base: string): string | null => {
    if (platform === "win32" && !pathApi.extname(base)) {
      // npm 글로벌 bin에는 확장자 없는 POSIX 셸 스크립트와 .cmd/.ps1이 공존하므로 PATHEXT를 먼저 확인합니다.
      for (const ext of extensions) {
        const candidate = `${base}${ext.toLowerCase()}`;
        if (exists(candidate)) return candidate;
        const upperCandidate = `${base}${ext.toUpperCase()}`;
        if (exists(upperCandidate)) return upperCandidate;
      }
    }
    if (exists(base)) {
      return base;
    }
    return null;
  };

  if (isAbsolute || hasDirSeparator) {
    return checkWithExtensions(trimmed);
  }

  const rawPath = getEnvValue(env, "PATH", platform) ?? "";
  const delimiter = platform === "win32" ? ";" : ":";
  for (const entry of rawPath.split(delimiter)) {
    const dir = entry.trim().replace(/^"(.*)"$/, "$1");
    if (!dir) continue;
    const hit = checkWithExtensions(pathApi.join(dir, trimmed));
    if (hit) return hit;
  }
  return null;
}

export interface ResolvedSpawnSpec {
  command: string;
  args: string[];
  resolvedPath: string;
  windowsVerbatimArguments?: boolean;
}

function quoteCmdToken(token: string): string {
  const sanitized = token.replace(/[\r\n]/g, " ").replace(/"/g, '""');
  if (sanitized.length === 0 || /[\s&()<>|^%!"]/.test(sanitized)) {
    return `"${sanitized}"`;
  }
  return sanitized;
}

function buildCmdVerbatimCommandLine(
  resolvedCmd: string,
  args: ReadonlyArray<string>,
): string {
  const cmdToken = `"${resolvedCmd.replace(/[\r\n]/g, " ").replace(/"/g, '""')}"`;
  const argTokens = args.map(quoteCmdToken);
  return `"${[cmdToken, ...argTokens].join(" ")}"`;
}

/**
 * Windows `.cmd`/`.bat`/`.ps1` 런처 스크립트를 셸 옵션 없이 안전하게 실행할 수 있도록
 * `cmd.exe` 또는 `powershell.exe` 실행 스펙으로 변환합니다.
 */
export function resolveSpawnSpec(
  binaryPath: string,
  args: ReadonlyArray<string>,
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
  deps: { exists?: (filePath: string) => boolean } = {},
): ResolvedSpawnSpec | null {
  const exists = deps.exists ?? isExistingFile;
  const resolved = resolveExecutablePath(binaryPath, env, platform, exists);
  if (!resolved) return null;

  if (platform !== "win32") {
    return { command: resolved, args: [...args], resolvedPath: resolved };
  }

  const ext = path.win32.extname(resolved).toLowerCase();
  if (ext === ".cmd" || ext === ".bat") {
    const comSpec = getEnvValue(env, "ComSpec", platform) || "cmd.exe";
    return {
      command: comSpec,
      args: ["/d", "/s", "/c", buildCmdVerbatimCommandLine(resolved, args)],
      resolvedPath: resolved,
      windowsVerbatimArguments: true,
    };
  }

  if (ext === ".ps1") {
    // npm 글로벌 설치 시 옆에 .cmd 런처가 존재하면 .cmd 경유가 훨씬 빠르고 인용 처리가 안정적입니다.
    const siblingCmd = resolved.replace(/\.ps1$/i, ".cmd");
    if (exists(siblingCmd)) {
      const comSpec = getEnvValue(env, "ComSpec", platform) || "cmd.exe";
      return {
        command: comSpec,
        args: ["/d", "/s", "/c", buildCmdVerbatimCommandLine(siblingCmd, args)],
        resolvedPath: siblingCmd,
        windowsVerbatimArguments: true,
      };
    }
    const systemRoot = getEnvValue(env, "SystemRoot", platform) || "C:\\Windows";
    const psExe = path.win32.join(
      systemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    return {
      command: exists(psExe) ? psExe : "powershell.exe",
      args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", resolved, ...args],
      resolvedPath: resolved,
    };
  }

  return { command: resolved, args: [...args], resolvedPath: resolved };
}

const CLAUDE_PACKAGE_ENTRIES: ReadonlyArray<ReadonlyArray<string>> = [
  ["node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"],
  ["node_modules", "@anthropic-ai", "claude-code", "cli.js"],
  ["..", "Packages", "Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe", "claude.exe"],
];

const PNPM_SHIM_TARGET_PATTERN = /^@"%~dp0\\([^"%\r\n]+)"[ \t]+%\*[ \t]*\r?$/m;

export interface ClaudeExecutableResolverDeps {
  exists?: (filePath: string) => boolean;
  readText?: (filePath: string) => string | null;
  resolvePath?: (
    binaryPath: string,
    env: Readonly<Record<string, string | undefined>>,
    platform: NodeJS.Platform,
  ) => string | null;
}

/**
 * Claude Agent SDK는 Windows에서 `.cmd`/`.bat`/`.ps1` 런처와 베어 명령명을 직접 spawn하지 못합니다.
 * 런처 심을 추적해 실제 네이티브 `claude.exe` 또는 `cli.js` 경로를 반환합니다.
 */
export function resolveClaudeExecutablePath(
  binaryPath: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
  deps: ClaudeExecutableResolverDeps = {},
): string | null {
  const exists = deps.exists ?? isExistingFile;
  const readText =
    deps.readText ??
    ((filePath: string) => {
      try {
        return fs.readFileSync(filePath, "utf8");
      } catch {
        return null;
      }
    });
  const resolvePath = deps.resolvePath ?? resolveExecutablePath;

  const resolved = resolvePath(binaryPath, env, platform);
  if (!resolved) return null;

  if (platform !== "win32") {
    return resolved;
  }

  const ext = path.win32.extname(resolved).toLowerCase();
  if (!WINDOWS_SHIM_EXTENSIONS.has(ext)) {
    return resolved;
  }

  const shimDir = path.win32.dirname(resolved);
  for (const segments of CLAUDE_PACKAGE_ENTRIES) {
    const candidate = path.win32.join(shimDir, ...segments);
    if (exists(candidate)) {
      return candidate;
    }
  }

  // .ps1 경로가 먼저 해석된 경우 옆의 .cmd 런처 내용도 확인합니다.
  const shimToRead = ext === ".ps1" ? resolved.replace(/\.ps1$/i, ".cmd") : resolved;
  const content = readText(shimToRead);
  if (content) {
    const match = PNPM_SHIM_TARGET_PATTERN.exec(content);
    const rawTarget = match?.[1];
    if (rawTarget) {
      const candidate = path.win32.join(path.win32.dirname(shimToRead), rawTarget);
      if (
        candidate.toLowerCase().endsWith("\\@anthropic-ai\\claude-code\\bin\\claude.exe") ||
        candidate.toLowerCase().endsWith("\\@anthropic-ai\\claude-code\\cli.js")
      ) {
        if (exists(candidate)) {
          return candidate;
        }
      }
    }
  }

  return resolved;
}
