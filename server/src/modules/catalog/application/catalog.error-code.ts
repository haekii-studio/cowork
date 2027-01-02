import type { ErrorCode } from "../../../shared/error/error-code";

export const CatalogErrorCode = {
  ITEM_NOT_FOUND: {
    code: "CATALOG_ITEM_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "카탈로그 항목을 찾을 수 없습니다.",
  },
  ITEM_ALREADY_EXISTS: {
    code: "CATALOG_ITEM_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "동일한 식별자의 카탈로그 항목이 이미 존재합니다.",
  },
  SKILL_FILE_NOT_FOUND: {
    code: "CATALOG_SKILL_FILE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "스킬 첨부 파일을 찾을 수 없습니다.",
  },
  FEED_SOURCE_NOT_FOUND: {
    code: "CATALOG_FEED_SOURCE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "피드 소스를 찾을 수 없습니다.",
  },
  FEED_SYNC_FAILED: {
    code: "CATALOG_FEED_SYNC_FAILED",
    httpStatus: 502,
    defaultMessage: "외부 피드 저장소 동기화에 실패했습니다.",
  },
  INVALID_LAYER1_REFERENCE: {
    code: "CATALOG_INVALID_LAYER1_REFERENCE",
    httpStatus: 400,
    defaultMessage: "참조한 레이어 1 온톨로지 항목이 존재하지 않거나 일치하지 않습니다.",
  },
  GOVERNANCE_VIOLATION: {
    code: "CATALOG_GOVERNANCE_VIOLATION",
    httpStatus: 400,
    defaultMessage: "스킬 거버넌스 검증을 통과하지 못했습니다.",
  },
  PROPOSAL_NOT_FOUND: {
    code: "CATALOG_PROPOSAL_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "역기여 개선 제안을 찾을 수 없습니다.",
  },
  REVISION_NOT_FOUND: {
    code: "CATALOG_REVISION_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 카탈로그 리비전을 찾을 수 없습니다.",
  },
  REVISION_VERSION_CONFLICT: {
    code: "CATALOG_REVISION_VERSION_CONFLICT",
    httpStatus: 409,
    defaultMessage: "동일한 버전의 리비전이 이미 존재합니다.",
  },
  UNSUPPORTED_MEDIA: {
    code: "CATALOG_UNSUPPORTED_MEDIA",
    httpStatus: 400,
    defaultMessage: "지원하지 않는 이미지 형식이거나 4MB를 초과했습니다.",
  },
  MEDIA_NOT_FOUND: {
    code: "CATALOG_MEDIA_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 카탈로그 이미지를 찾을 수 없습니다.",
  },
  APP_NOT_FOUND: {
    code: "CATALOG_APP_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "등록된 인앱을 찾을 수 없습니다.",
  },
  APP_ACCESS_DENIED: {
    code: "CATALOG_APP_ACCESS_DENIED",
    httpStatus: 403,
    defaultMessage: "이 인앱에 접근할 수 있는 그룹 권한이 없습니다.",
  },
  APP_NOT_APPROVED: {
    code: "CATALOG_APP_NOT_APPROVED",
    httpStatus: 403,
    defaultMessage: "아직 관리자가 설치 승인하지 않은 인앱입니다.",
  },
  APP_REAPPROVAL_NOT_PENDING: {
    code: "CATALOG_APP_REAPPROVAL_NOT_PENDING",
    httpStatus: 409,
    defaultMessage: "승인 또는 재승인 대기 중인 변경 사항이 없습니다.",
  },
  GIT_CONNECTION_NOT_FOUND: {
    code: "CATALOG_GIT_CONNECTION_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "Git 호스팅 연결을 찾을 수 없습니다.",
  },
  GIT_REPO_NOT_FOUND: {
    code: "CATALOG_GIT_REPO_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "연결된 Git 저장소를 찾을 수 없습니다.",
  },
  GIT_BASE_URL_TOKEN_REQUIRED: {
    code: "CATALOG_GIT_BASE_URL_TOKEN_REQUIRED",
    httpStatus: 400,
    defaultMessage: "서버 Base URL을 변경할 때는 보안을 위해 새 인증 토큰을 함께 입력해야 합니다.",
  },
  GIT_VERIFY_FAILED: {
    code: "CATALOG_GIT_VERIFY_FAILED",
    httpStatus: 422,
    defaultMessage: "Git 호스팅 연결 검증에 실패했습니다.",
  },
  GIT_SYNC_FAILED: {
    code: "CATALOG_GIT_SYNC_FAILED",
    httpStatus: 502,
    defaultMessage: "Git 저장소 동기화에 실패했습니다.",
  },
  GIT_WEBHOOK_INVALID_SIGNATURE: {
    code: "CATALOG_GIT_WEBHOOK_INVALID_SIGNATURE",
    httpStatus: 401,
    defaultMessage: "Git 웹훅 서명이 올바르지 않습니다.",
  },
  PLUGIN_SOURCE_GIT_ONLY: {
    code: "PLUGIN_SOURCE_GIT_ONLY",
    httpStatus: 410,
    defaultMessage:
      "플러그인 생성·수정은 Git 저장소 동기화로만 가능합니다. /builder/sources에서 저장소를 연결해 주세요.",
  },
} as const satisfies Record<string, ErrorCode>;
