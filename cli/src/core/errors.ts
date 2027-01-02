export type FellowErrorCode =
  | "E_AUTH_REQUIRED"
  | "E_INTERACTION_REQUIRED"
  | "E_DRIFT_DETECTED"
  | "E_PERMISSION_DENIED"
  | "E_GIT_SOURCE_PROTECTED"
  | "E_NOT_FOUND"
  | "E_VALIDATION_FAILED";

export interface FellowCliErrorOptions {
  hint?: string;
  details?: unknown;
  exitCode?: number;
  cause?: unknown;
}

/**
 * 에이전트와 CI가 안정적으로 판별할 수 있는 닫힌 에러 코드를 담은 CLI 예외입니다.
 */
export class FellowCliError extends Error {
  readonly code: FellowErrorCode;
  readonly hint?: string;
  readonly details?: unknown;
  readonly exitCode: number;

  constructor(code: FellowErrorCode, message: string, options: FellowCliErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "FellowCliError";
    this.code = code;
    this.hint = options.hint;
    this.details = options.details;
    this.exitCode = options.exitCode ?? 1;
  }
}

interface HttpLikeError {
  name?: string;
  status: number;
  message: string;
  code?: string;
}

function isHttpLikeError(err: unknown): err is HttpLikeError {
  return (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    typeof (err as { status: unknown }).status === "number" &&
    "message" in err &&
    typeof (err as { message: unknown }).message === "string"
  );
}

/**
 * HTTP 또는 일반 예외를 닫힌 FellowErrorCode 집합으로 정규화합니다.
 */
export function mapUnknownErrorToCliError(err: unknown): FellowCliError {
  if (err instanceof FellowCliError) {
    return err;
  }

  if (isHttpLikeError(err)) {
    if (err.status === 401) {
      return new FellowCliError("E_AUTH_REQUIRED", err.message, {
        hint: "'fellow login' 으로 다시 인증하거나 FELLOW_TOKEN 환경변수를 확인하세요.",
        cause: err,
      });
    }
    if (err.status === 403) {
      return new FellowCliError("E_PERMISSION_DENIED", err.message, {
        hint: "필요한 권한(예: knowledge.write) 또는 프로젝트 접근 권한을 확인하세요.",
        cause: err,
      });
    }
    if (err.status === 410 || err.code === "PLUGIN_SOURCE_GIT_ONLY") {
      return new FellowCliError("E_GIT_SOURCE_PROTECTED", err.message, {
        hint: "Git 연결 자산은 원본 저장소에서 수정하거나 'fellow propose' 로 개선안을 제안하세요.",
        cause: err,
      });
    }
    if (err.status === 404) {
      return new FellowCliError("E_NOT_FOUND", err.message, { cause: err });
    }
    return new FellowCliError("E_VALIDATION_FAILED", err.message, {
      details: err.code ? { serverCode: err.code, httpStatus: err.status } : { httpStatus: err.status },
      cause: err,
    });
  }

  const message = err instanceof Error ? err.message : String(err);
  return new FellowCliError("E_VALIDATION_FAILED", message, { cause: err });
}
