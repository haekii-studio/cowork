import { randomBytes } from "node:crypto";

export const PUBLIC_ID_LENGTH = 12;
export const PUBLIC_ID_ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const PUBLIC_ID_REGEX = /^[0-9A-Za-z]{12}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// 62 * 4 = 248: 248~255 바이트를 폐기해 Base62 모듈러 편향을 제거합니다.
const REJECTION_LIMIT = 248;
const DEFAULT_MAX_RETRIES = 5;

export function generatePublicId(
  randomBytesFn: (size: number) => Uint8Array = randomBytes,
): string {
  let result = "";
  while (result.length < PUBLIC_ID_LENGTH) {
    const chunk = randomBytesFn(24);
    for (let i = 0; i < chunk.length && result.length < PUBLIC_ID_LENGTH; i += 1) {
      const byte = chunk[i]!;
      if (byte < REJECTION_LIMIT) {
        result += PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length];
      }
    }
  }
  return result;
}

export function isPublicId(value: string): boolean {
  return PUBLIC_ID_REGEX.test(value);
}

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

interface PgLikeError {
  code?: string;
  constraint?: string;
  detail?: string;
  message?: string;
  cause?: unknown;
}

/**
 * PostgreSQL UNIQUE 위반(23505) 중 public_id 제약 충돌인지 판별합니다.
 * 이메일·슬러그 등 다른 고유 제약 위반은 재시도하지 않고 즉시 상위로 전달합니다.
 */
export function isPublicIdUniqueConflict(err: unknown): boolean {
  let current: unknown = err;
  const visited = new Set<unknown>();
  while (typeof current === "object" && current !== null && !visited.has(current)) {
    visited.add(current);
    const pgErr = current as PgLikeError;
    if (pgErr.code === "23505") {
      const constraint =
        typeof pgErr.constraint === "string" ? pgErr.constraint.toLowerCase() : "";
      const detail = typeof pgErr.detail === "string" ? pgErr.detail.toLowerCase() : "";
      const message = typeof pgErr.message === "string" ? pgErr.message.toLowerCase() : "";
      return (
        constraint.includes("public_id") ||
        detail.includes("(public_id)=") ||
        message.includes("public_id")
      );
    }
    current = pgErr.cause;
  }
  return false;
}

export interface PublicIdRetryOptions {
  /** 최초 1회 시도 이후 public_id 충돌 시 허용할 최대 재시도 횟수(기본 5회, 총 6회). */
  maxRetries?: number;
  generateId?: () => string;
  isConflict?: (err: unknown) => boolean;
}

/**
 * public_id UNIQUE 충돌 시 새 식별자를 발급해 최대 maxRetries회까지 재시도합니다.
 * 트랜잭션 중단(25P02)을 피하려면 inWriteTx 바깥에서 이 헬퍼로 감싸서 호출해야 합니다.
 */
export async function withPublicIdRetry<T>(
  operation: (publicId: string, attempt: number) => Promise<T>,
  options: PublicIdRetryOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  if (!Number.isInteger(maxRetries) || maxRetries < 0) {
    throw new RangeError("maxRetries는 0 이상의 정수여야 합니다.");
  }
  const generateId = options.generateId ?? generatePublicId;
  const isConflict = options.isConflict ?? isPublicIdUniqueConflict;

  let lastError: unknown;
  const maxAttempts = maxRetries + 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const publicId = generateId();
    try {
      return await operation(publicId, attempt);
    } catch (err) {
      if (!isConflict(err)) {
        throw err;
      }
      lastError = err;
    }
  }
  throw lastError;
}
