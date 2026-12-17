import { BusinessException } from "../error/business-exception";
import { CommonErrorCode } from "../error/error-code";

interface PgLikeError {
  code?: string;
  constraint?: string;
  cause?: PgLikeError;
}

function findPgCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const pgErr = err as PgLikeError;
  if (typeof pgErr.code === "string") return pgErr.code;
  if (pgErr.cause) return findPgCode(pgErr.cause);
  return undefined;
}

/**
 * PostgreSQL 무결성 제약 위반을 표준 409 Conflict 비즈니스 예외로 변환합니다.
 */
export function rethrowPgIntegrityError(err: unknown): never {
  const code = findPgCode(err);
  if (code === "23505") {
    throw new BusinessException(
      CommonErrorCode.CONFLICT,
      "중복된 고유 값이 이미 존재합니다.",
    );
  }
  if (code === "23503") {
    throw new BusinessException(
      CommonErrorCode.CONFLICT,
      "참조 대상이 존재하지 않거나 연관 데이터 때문에 처리할 수 없습니다.",
    );
  }
  throw err;
}
