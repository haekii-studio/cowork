/**
 * Windows 환경변수 대소문자 중복을 정리하고, Electron/Crashpad 상속 오염 변수를 제거합니다.
 */
const ALWAYS_STRIPPED_ENV_KEYS = new Set([
  "ELECTRON_RUN_AS_NODE",
  "CHROME_CRASHPAD_PIPE_NAME",
]);

/**
 * Windows는 환경변수 키를 대소문자 구분 없이 취급하므로 `PATH`/`Path` 충돌을 제거하고
 * 표준 대소문자(`Path` 등)로 정규화합니다.
 */
export function normalizeWindowsEnv(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform = process.platform,
): Record<string, string | undefined> {
  if (platform !== "win32") {
    return { ...env };
  }

  const canonicalKeys = new Map<string, string>();
  const values = new Map<string, string | undefined>();

  for (const [key, value] of Object.entries(env)) {
    const upper = key.toUpperCase();
    // PATH는 Windows 표준 표기인 Path로 통일해 하위 도구 간 중복 전달을 막습니다.
    const preferredKey = upper === "PATH" ? "Path" : key;
    if (!canonicalKeys.has(upper)) {
      canonicalKeys.set(upper, preferredKey);
      values.set(upper, value);
      continue;
    }
    const existing = values.get(upper);
    // 뒤에 들어온 값이 정의돼 있거나 기존 값이 비어 있을 때만 덮어씁니다.
    if (value !== undefined || existing === undefined) {
      values.set(upper, value);
      if (upper === "PATH") {
        canonicalKeys.set(upper, "Path");
      }
    }
  }

  const normalized: Record<string, string | undefined> = {};
  for (const [upper, canonical] of canonicalKeys.entries()) {
    const val = values.get(upper);
    if (val !== undefined) {
      normalized[canonical] = val;
    }
  }
  return normalized;
}

export interface SanitizeEnvOptions {
  /** 대소문자 무시하고 추가로 제거할 환경변수 이름 목록 */
  extraStripKeys?: ReadonlyArray<string>;
  /** 최종적으로 덮어쓸 환경변수 값 */
  overrides?: Readonly<Record<string, string | undefined>>;
  platform?: NodeJS.Platform;
}

/**
 * 자식 CLI 프로세스에 전달할 안전한 환경변수 맵을 생성합니다.
 */
export function buildSanitizedChildEnv(
  baseEnv: Readonly<Record<string, string | undefined>>,
  options: SanitizeEnvOptions = {},
): Record<string, string> {
  const platform = options.platform ?? process.platform;
  const stripSet = new Set<string>(ALWAYS_STRIPPED_ENV_KEYS);
  for (const key of options.extraStripKeys ?? []) {
    stripSet.add(key.toUpperCase());
  }

  const normalized = normalizeWindowsEnv(baseEnv, platform);
  const result: Record<string, string> = {};

  for (const [key, value] of Object.entries(normalized)) {
    if (value === undefined) continue;
    if (stripSet.has(key.toUpperCase())) continue;
    result[key] = value;
  }

  if (options.overrides) {
    for (const [key, value] of Object.entries(options.overrides)) {
      const upper = key.toUpperCase();
      // Windows 대소문자 충돌 방지를 위해 기존 동일 키를 먼저 삭제합니다.
      if (platform === "win32") {
        for (const existingKey of Object.keys(result)) {
          if (existingKey.toUpperCase() === upper) {
            delete result[existingKey];
          }
        }
      }
      if (value !== undefined) {
        result[platform === "win32" && upper === "PATH" ? "Path" : key] = value;
      }
    }
  }

  return result;
}

/**
 * 사용자가 입력한 실행 인수 문자열을 argv 배열로 분리합니다(따옴표 및 이스케이프 지원).
 */
export function tokenizeCliArgs(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const input = raw.trim();
  if (!input) return [];

  const tokens: string[] = [];
  let current = "";
  let inQuote: "'" | '"' | null = null;
  let tokenStarted = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;

    if (inQuote === "'") {
      if (ch === "'") {
        inQuote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (inQuote === '"') {
      if (ch === "\\" && i + 1 < input.length) {
        const next = input[i + 1]!;
        if (next === '"' || next === "\\" || next === "$") {
          current += next;
          i += 1;
          continue;
        }
      }
      if (ch === '"') {
        inQuote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      inQuote = ch;
      tokenStarted = true;
      continue;
    }

    if (ch === "\\" && i + 1 < input.length && /\s/.test(input[i + 1]!)) {
      current += input[i + 1]!;
      tokenStarted = true;
      i += 1;
      continue;
    }

    if (/\s/.test(ch)) {
      if (tokenStarted) {
        tokens.push(current);
        current = "";
        tokenStarted = false;
      }
      continue;
    }

    current += ch;
    tokenStarted = true;
  }

  if (tokenStarted) {
    tokens.push(current);
  }
  return tokens;
}
