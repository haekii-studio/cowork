export interface ErrorCode {
  readonly code: string;
  readonly httpStatus: number;
  readonly defaultMessage: string;
}

export const CommonErrorCode = {
  INVALID_REQUEST: {
    code: "COMMON_INVALID_REQUEST",
    httpStatus: 400,
    defaultMessage: "요청 값이 올바르지 않습니다.",
  },
  UNAUTHORIZED: {
    code: "COMMON_UNAUTHORIZED",
    httpStatus: 401,
    defaultMessage: "인증이 필요합니다.",
  },
  FORBIDDEN: {
    code: "COMMON_FORBIDDEN",
    httpStatus: 403,
    defaultMessage: "이 작업을 수행할 권한이 없습니다.",
  },
  NOT_FOUND: {
    code: "COMMON_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 리소스를 찾을 수 없습니다.",
  },
  CONFLICT: {
    code: "COMMON_CONFLICT",
    httpStatus: 409,
    defaultMessage: "이미 존재하는 리소스이거나 상태 충돌이 발생했습니다.",
  },
  RATE_LIMITED: {
    code: "COMMON_RATE_LIMITED",
    httpStatus: 429,
    defaultMessage: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
  },
  INTERNAL_ERROR: {
    code: "COMMON_INTERNAL_ERROR",
    httpStatus: 500,
    defaultMessage: "서버 내부 오류가 발생했습니다.",
  },
} as const satisfies Record<string, ErrorCode>;
