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
  INVALID_OTP: {
    code: "IDENTITY_INVALID_OTP",
    httpStatus: 401,
    defaultMessage: "인증 코드가 올바르지 않거나 만료되었습니다.",
  },
  SESSION_NOT_FOUND: {
    code: "IDENTITY_SESSION_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "해당 기기 세션을 찾을 수 없거나 이미 로그아웃되었습니다.",
  },
  DEVICE_LIMIT_EXCEEDED: {
    code: "IDENTITY_DEVICE_LIMIT_EXCEEDED",
    httpStatus: 409,
    defaultMessage: "최대 로그인 기기 수(5대)를 초과했습니다. 기존 기기 1대를 해제해 주세요.",
  },
  INVALID_DEVICE_CHALLENGE: {
    code: "IDENTITY_INVALID_DEVICE_CHALLENGE",
    httpStatus: 401,
    defaultMessage: "기기 선택 세션이 만료되었습니다. 다시 로그인해 주세요.",
  },
  INSUFFICIENT_SCOPE: {
    code: "IDENTITY_INSUFFICIENT_SCOPE",
    httpStatus: 403,
    defaultMessage: "토큰에 필요한 스코프가 없습니다.",
  },
  USER_NOT_FOUND: {
    code: "IDENTITY_USER_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "사용자를 찾을 수 없습니다.",
  },
  USER_ALREADY_EXISTS: {
    code: "IDENTITY_USER_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "이미 등록된 이메일입니다.",
  },
  SETUP_ALREADY_COMPLETED: {
    code: "IDENTITY_SETUP_ALREADY_COMPLETED",
    httpStatus: 409,
    defaultMessage: "이미 초기 설정이 완료된 워크스페이스입니다. 로그인해 주세요.",
  },
  INVITATION_NOT_FOUND: {
    code: "IDENTITY_INVITATION_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "초대장을 찾을 수 없거나 만료되었습니다.",
  },
  LAST_OWNER_REQUIRED: {
    code: "IDENTITY_LAST_OWNER_REQUIRED",
    httpStatus: 409,
    defaultMessage:
      "최소 1명의 활성 소유자가 필요합니다. 유일한 소유자는 먼저 다른 멤버에게 소유자를 이전해 주세요.",
  },
  INVALID_OWNER_TRANSFER: {
    code: "IDENTITY_INVALID_OWNER_TRANSFER",
    httpStatus: 400,
    defaultMessage: "소유자 이전 대상이 올바르지 않습니다.",
  },
  AI_QUOTA_EXCEEDED: {
    code: "IDENTITY_AI_QUOTA_EXCEEDED",
    httpStatus: 429,
    defaultMessage: "이번 달 회사 공용 AI 토큰 한도를 초과했습니다. 관리자에게 한도 조정을 요청하세요.",
  },
  ROLE_NOT_FOUND: {
    code: "IDENTITY_ROLE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "역할을 찾을 수 없습니다.",
  },
  ROLE_ALREADY_EXISTS: {
    code: "IDENTITY_ROLE_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "이미 같은 슬러그의 역할이 존재합니다.",
  },
  SYSTEM_ROLE_PROTECTED: {
    code: "IDENTITY_SYSTEM_ROLE_PROTECTED",
    httpStatus: 409,
    defaultMessage: "기본 시스템 역할은 삭제하거나 핵심 권한을 축소할 수 없습니다.",
  },
  PRIVILEGE_ESCALATION_DENIED: {
    code: "IDENTITY_PRIVILEGE_ESCALATION_DENIED",
    httpStatus: 403,
    defaultMessage: "자신이 보유하지 않은 권한은 다른 역할에 부여할 수 없습니다.",
  },
  SELF_ROLE_LOCKOUT_DENIED: {
    code: "IDENTITY_SELF_ROLE_LOCKOUT_DENIED",
    httpStatus: 409,
    defaultMessage: "본인 역할의 권한 관리(roles.manage)는 스스로 해제할 수 없습니다.",
  },
  INVALID_FALLBACK_ROLE: {
    code: "IDENTITY_INVALID_FALLBACK_ROLE",
    httpStatus: 400,
    defaultMessage: "삭제 후 전환할 대체 역할이 올바르지 않습니다.",
  },
  TEAM_NOT_FOUND: {
    code: "IDENTITY_TEAM_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "팀을 찾을 수 없습니다.",
  },
  TEAM_ALREADY_EXISTS: {
    code: "IDENTITY_TEAM_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "이미 같은 슬러그의 팀이 존재합니다.",
  },
  GROUP_NOT_FOUND: {
    code: "IDENTITY_GROUP_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "그룹을 찾을 수 없습니다.",
  },
  GROUP_ALREADY_EXISTS: {
    code: "IDENTITY_GROUP_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "이미 같은 슬러그의 그룹이 존재합니다.",
  },
  OAUTH_CLIENT_NOT_FOUND: {
    code: "IDENTITY_OAUTH_CLIENT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "등록되지 않았거나 비활성화된 인앱 OAuth 클라이언트입니다.",
  },
  OAUTH_INVALID_REQUEST: {
    code: "IDENTITY_OAUTH_INVALID_REQUEST",
    httpStatus: 400,
    defaultMessage: "OAuth 인증 요청 파라미터가 올바르지 않습니다.",
  },
  OAUTH_INVALID_GRANT: {
    code: "IDENTITY_OAUTH_INVALID_GRANT",
    httpStatus: 400,
    defaultMessage: "유효하지 않거나 만료된 인가 코드 또는 리프레시 토큰입니다.",
  },
  OAUTH_ACCESS_DENIED: {
    code: "IDENTITY_OAUTH_ACCESS_DENIED",
    httpStatus: 403,
    defaultMessage: "사용자가 인앱 권한 요청을 거부했습니다.",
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
    defaultMessage: "프로젝트 루트 마커 토큰(.cowork-project.json / 하위 호환 .cowork-project.json)이 누락되었거나 일치하지 않습니다.",
  },
} as const satisfies Record<string, ErrorCode>;
