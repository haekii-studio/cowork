import type { ErrorCode } from "../../../shared/error/error-code";

export const IdentityErrorCode = {
  INVALID_CREDENTIALS: {
    code: "IDENTITY_INVALID_CREDENTIALS",
    httpStatus: 401,
    defaultMessage: "이메일 또는 비밀번호가 올바르지 않습니다.",
  },
  INVALID_TOKEN: {
    code: "IDENTITY_INVALID_TOKEN",
    httpStatus: 401,
    defaultMessage: "유효하지 않거나 만료된 토큰입니다.",
  },
  INSUFFICIENT_SCOPE: {
    code: "IDENTITY_INSUFFICIENT_SCOPE",
    httpStatus: 403,
    defaultMessage: "토큰에 필요한 스코프가 없습니다.",
  },
  PROJECT_NOT_FOUND: {
    code: "IDENTITY_PROJECT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "등록된 프로젝트를 찾을 수 없습니다.",
  },
  PROJECT_NOT_ALLOWED: {
    code: "IDENTITY_PROJECT_NOT_ALLOWED",
    httpStatus: 403,
    defaultMessage: "화이트리스트에 없거나 접근이 허용되지 않은 프로젝트입니다.",
  },
  PROJECT_MARKER_INVALID: {
    code: "IDENTITY_PROJECT_MARKER_INVALID",
    httpStatus: 403,
    defaultMessage: "프로젝트 루트 마커 토큰(.den-project.json)이 누락되었거나 일치하지 않습니다.",
  },
  USER_ALREADY_EXISTS: {
    code: "IDENTITY_USER_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "이미 등록된 이메일입니다.",
  },
} as const satisfies Record<string, ErrorCode>;
