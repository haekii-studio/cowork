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
} as const satisfies Record<string, ErrorCode>;
