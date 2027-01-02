import pc from "picocolors";
import { FellowCliError } from "./errors.js";

export type OutputFormat = "text" | "json";

export interface OutputOptionInput {
  output?: string;
  json?: boolean;
}

/**
 * 명령 옵션과 argv에서 출력 형식(`text` | `json`)을 일관되게 해석합니다.
 */
export function resolveOutputFormat(
  opts?: OutputOptionInput,
  argv: readonly string[] = process.argv,
): OutputFormat {
  if (opts?.json === true) {
    return "json";
  }
  if (opts?.output !== undefined) {
    const normalized = opts.output.trim().toLowerCase();
    if (normalized === "json" || normalized === "text") {
      return normalized;
    }
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `지원하지 않는 출력 형식입니다: '${opts.output}'.`,
      { hint: "-o text 또는 -o json 을 지정하세요." },
    );
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === "--json" || arg === "--output=json" || arg === "-o=json") {
      return "json";
    }
    if ((arg === "-o" || arg === "--output") && argv[i + 1]?.toLowerCase() === "json") {
      return "json";
    }
  }
  return "text";
}

export function printJson(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}

/**
 * JSON 모드에서는 에이전트·CI 파서가 stdout만 읽어도 오류 코드를 해석할 수 있게 stdout으로 출력합니다.
 */
export function printCliError(error: FellowCliError, format: OutputFormat): void {
  if (format === "json") {
    const payload: {
      ok: false;
      error: {
        code: FellowCliError["code"];
        message: string;
        hint?: string;
        details?: unknown;
      };
    } = {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
      },
    };
    if (error.hint) {
      payload.error.hint = error.hint;
    }
    if (error.details !== undefined) {
      payload.error.details = error.details;
    }
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.error(pc.red(`오류 [${error.code}]: ${error.message}`));
  if (error.hint) {
    console.error(pc.yellow(`힌트: ${error.hint}`));
  }
}
