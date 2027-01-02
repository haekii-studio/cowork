import { execFile, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ensureConfigDir } from "./profiles.js";

const tokenRecordSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  expiresAt: z.string().min(1).optional(),
  authType: z.enum(["oauth", "pat"]),
  scope: z.string().optional(),
});

export type TokenRecord = z.infer<typeof tokenRecordSchema>;

export type TokenBackendKind = "dpapi" | "macos-keychain" | "secret-tool" | "file";

export interface TokenStoreBackend {
  readonly kind: TokenBackendKind;
  get(profileName: string): Promise<TokenRecord | null>;
  set(profileName: string, record: TokenRecord): Promise<void>;
  delete(profileName: string): Promise<void>;
}

const KEYCHAIN_SERVICE = "fellow-cli";
const SECRET_SUBDIR = "secrets";

let linuxFallbackWarned = false;

function hashProfileKey(profileName: string): string {
  return crypto.createHash("sha256").update(profileName, "utf8").digest("hex");
}

function parseTokenRecord(raw: string): TokenRecord | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = tokenRecordSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

function execFileWithStdin(
  command: string,
  args: readonly string[],
  stdinData?: string,
  timeoutMs = 15_000,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      [...args],
      {
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          // 원본 토큰이 오류 메시지에 섞이지 않도록 최소 정보만 전달합니다.
          const exitCode = typeof error.code === "number" ? ` (exit ${error.code})` : "";
          reject(new Error(`키체인 명령 실행 실패: ${command}${exitCode}`));
          return;
        }
        resolve({ stdout, stderr });
      },
    );
    if (stdinData !== undefined && child.stdin) {
      child.stdin.write(stdinData, "utf8");
      child.stdin.end();
    }
  });
}

function isCommandAvailable(command: string): boolean {
  try {
    if (process.platform === "win32") {
      execFileSync("where.exe", [command], { stdio: "ignore", windowsHide: true });
    } else {
      execFileSync("which", [command], { stdio: "ignore" });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 격리 테스트 및 secret-tool 미설치 Linux 환경용 파일 저장소 (0600 권한).
 */
export function createFileTokenBackend(): TokenStoreBackend {
  const filePathFor = (profileName: string): string => {
    const dir = ensureConfigDir(SECRET_SUBDIR);
    return path.join(dir, `${hashProfileKey(profileName)}.json`);
  };

  return {
    kind: "file",
    async get(profileName: string): Promise<TokenRecord | null> {
      const filePath = filePathFor(profileName);
      if (!existsSync(filePath)) {
        return null;
      }
      return parseTokenRecord(readFileSync(filePath, "utf8"));
    },
    async set(profileName: string, record: TokenRecord): Promise<void> {
      const validated = tokenRecordSchema.parse(record);
      const filePath = filePathFor(profileName);
      writeFileSync(filePath, `${JSON.stringify(validated)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
    },
    async delete(profileName: string): Promise<void> {
      const filePath = filePathFor(profileName);
      if (existsSync(filePath)) {
        unlinkSync(filePath);
      }
    },
  };
}

/**
 * Windows DPAPI(CurrentUser) 기반 암호화 파일 저장소.
 * 네이티브 C++ 애드온 없이 PowerShell ProtectedData로 암복호화합니다.
 * 평문 토큰은 명령줄 인자가 아닌 표준 입력(stdin)으로만 전달합니다.
 */
export function createDpapiTokenBackend(): TokenStoreBackend {
  const filePathFor = (profileName: string): string => {
    const dir = ensureConfigDir(SECRET_SUBDIR);
    return path.join(dir, `${hashProfileKey(profileName)}.dpapi`);
  };

  const resolvePowerShell = (): string => {
    if (isCommandAvailable("powershell.exe")) {
      return "powershell.exe";
    }
    return "pwsh";
  };

  return {
    kind: "dpapi",
    async get(profileName: string): Promise<TokenRecord | null> {
      const filePath = filePathFor(profileName);
      if (!existsSync(filePath)) {
        return null;
      }
      const cipherBase64 = readFileSync(filePath, "utf8").trim();
      if (!cipherBase64) {
        return null;
      }
      const script = [
        "$ErrorActionPreference = 'Stop'",
        "Add-Type -AssemblyName System.Security",
        "$b64 = [Console]::In.ReadToEnd().Trim()",
        "$enc = [Convert]::FromBase64String($b64)",
        "$raw = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
        "[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($raw))",
      ].join("; ");

      const { stdout } = await execFileWithStdin(
        resolvePowerShell(),
        ["-NoProfile", "-NonInteractive", "-Command", script],
        cipherBase64,
      );
      return parseTokenRecord(stdout);
    },
    async set(profileName: string, record: TokenRecord): Promise<void> {
      const validated = tokenRecordSchema.parse(record);
      const plaintext = JSON.stringify(validated);
      const script = [
        "$ErrorActionPreference = 'Stop'",
        "Add-Type -AssemblyName System.Security",
        "$plain = [Console]::In.ReadToEnd()",
        "$bytes = [System.Text.Encoding]::UTF8.GetBytes($plain)",
        "$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
        "[Console]::Out.Write([Convert]::ToBase64String($enc))",
      ].join("; ");

      const { stdout } = await execFileWithStdin(
        resolvePowerShell(),
        ["-NoProfile", "-NonInteractive", "-Command", script],
        plaintext,
      );
      const cipherBase64 = stdout.trim();
      if (!cipherBase64) {
        throw new Error("Windows DPAPI 암호화 결과가 비어 있습니다.");
      }
      const filePath = filePathFor(profileName);
      writeFileSync(filePath, cipherBase64, { encoding: "utf8", mode: 0o600 });
    },
    async delete(profileName: string): Promise<void> {
      const filePath = filePathFor(profileName);
      if (existsSync(filePath)) {
        unlinkSync(filePath);
      }
    },
  };
}

/**
 * macOS Keychain(`security`) 저장소.
 * `security -i` stdin 모드를 사용해 프로세스 목록에 토큰이 노출되지 않도록 합니다.
 */
export function createMacOsKeychainBackend(): TokenStoreBackend {
  const escapeSecurityArg = (value: string): string =>
    `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

  return {
    kind: "macos-keychain",
    async get(profileName: string): Promise<TokenRecord | null> {
      try {
        const { stdout } = await execFileWithStdin("security", [
          "find-generic-password",
          "-s",
          KEYCHAIN_SERVICE,
          "-a",
          profileName,
          "-w",
        ]);
        const hexOrRaw = stdout.trim();
        if (!hexOrRaw) {
          return null;
        }
        const parsed = parseTokenRecord(hexOrRaw);
        if (parsed) {
          return parsed;
        }
        // security -w 는 비ASCII 또는 긴 값이 있을 때 hex로 반환할 수 있음
        if (/^[0-9a-fA-F]+$/.test(hexOrRaw) && hexOrRaw.length % 2 === 0) {
          return parseTokenRecord(Buffer.from(hexOrRaw, "hex").toString("utf8"));
        }
        return null;
      } catch {
        return null;
      }
    },
    async set(profileName: string, record: TokenRecord): Promise<void> {
      const validated = tokenRecordSchema.parse(record);
      const serialized = JSON.stringify(validated);
      // security -i 를 통해 stdin 으로 전달하여 ps 목록에 비밀값 노출 방지
      const cmd = `add-generic-password -U -s ${escapeSecurityArg(KEYCHAIN_SERVICE)} -a ${escapeSecurityArg(profileName)} -w ${escapeSecurityArg(serialized)}\n`;
      await execFileWithStdin("security", ["-i"], cmd);
    },
    async delete(profileName: string): Promise<void> {
      try {
        await execFileWithStdin("security", [
          "delete-generic-password",
          "-s",
          KEYCHAIN_SERVICE,
          "-a",
          profileName,
        ]);
      } catch {
        // 이미 삭제되었거나 항목이 없는 경우 무시
      }
    },
  };
}

/**
 * Linux `secret-tool`(libsecret) 저장소.
 */
export function createSecretToolBackend(): TokenStoreBackend {
  return {
    kind: "secret-tool",
    async get(profileName: string): Promise<TokenRecord | null> {
      try {
        const { stdout } = await execFileWithStdin("secret-tool", [
          "lookup",
          "service",
          KEYCHAIN_SERVICE,
          "profile",
          profileName,
        ]);
        const trimmed = stdout.trim();
        return trimmed ? parseTokenRecord(trimmed) : null;
      } catch {
        return null;
      }
    },
    async set(profileName: string, record: TokenRecord): Promise<void> {
      const validated = tokenRecordSchema.parse(record);
      await execFileWithStdin(
        "secret-tool",
        [
          "store",
          `--label=Fellow CLI (${profileName})`,
          "service",
          KEYCHAIN_SERVICE,
          "profile",
          profileName,
        ],
        JSON.stringify(validated),
      );
    },
    async delete(profileName: string): Promise<void> {
      try {
        await execFileWithStdin("secret-tool", [
          "clear",
          "service",
          KEYCHAIN_SERVICE,
          "profile",
          profileName,
        ]);
      } catch {
        // 항목이 없는 경우 무시
      }
    },
  };
}

export function getDefaultTokenBackend(): TokenStoreBackend {
  if (process.env.FELLOW_TOKEN_STORE_MODE?.trim().toLowerCase() === "file") {
    return createFileTokenBackend();
  }
  if (process.platform === "win32") {
    return createDpapiTokenBackend();
  }
  if (process.platform === "darwin") {
    return createMacOsKeychainBackend();
  }
  if (isCommandAvailable("secret-tool")) {
    return createSecretToolBackend();
  }
  if (!linuxFallbackWarned) {
    linuxFallbackWarned = true;
    process.stderr.write(
      "안내: secret-tool을 찾을 수 없어 0600 권한의 ~/.fellow/secrets/ 파일 저장소를 사용합니다.\n",
    );
  }
  return createFileTokenBackend();
}

export interface ResolvedToken {
  record: TokenRecord;
  source: "env" | "keychain";
}

/**
 * 읽기 우선순위: FELLOW_TOKEN 환경변수 -> OS 키체인.
 */
export async function resolveToken(
  profileName: string,
  backend: TokenStoreBackend = getDefaultTokenBackend(),
): Promise<ResolvedToken | null> {
  const envToken = process.env.FELLOW_TOKEN?.trim();
  if (envToken) {
    return {
      source: "env",
      record: {
        accessToken: envToken,
        authType: "pat",
      },
    };
  }
  const stored = await backend.get(profileName);
  if (!stored) {
    return null;
  }
  return {
    source: "keychain",
    record: stored,
  };
}

export async function saveToken(
  profileName: string,
  record: TokenRecord,
  backend: TokenStoreBackend = getDefaultTokenBackend(),
): Promise<void> {
  await backend.set(profileName, record);
}

export async function deleteToken(
  profileName: string,
  backend: TokenStoreBackend = getDefaultTokenBackend(),
): Promise<void> {
  await backend.delete(profileName);
}

export function isTokenExpired(record: TokenRecord, skewSeconds = 30): boolean {
  if (!record.expiresAt) {
    return false;
  }
  const expiresMs = Date.parse(record.expiresAt);
  if (Number.isNaN(expiresMs)) {
    return false;
  }
  return Date.now() + skewSeconds * 1000 >= expiresMs;
}
