import type { ErrorCode } from "../../../shared/error/error-code";

export const BrandingErrorCode = {
  ASSET_NOT_FOUND: {
    code: "BRANDING_ASSET_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 브랜드 로고 자산을 찾을 수 없습니다.",
  },
  UNSUPPORTED_ASSET: {
    code: "BRANDING_UNSUPPORTED_ASSET",
    httpStatus: 400,
    defaultMessage: "지원하지 않는 로고 이미지 형식이거나 파일 크기가 초과되었습니다.",
  },
  INVALID_SLOT: {
    code: "BRANDING_INVALID_SLOT",
    httpStatus: 400,
    defaultMessage: "유효하지 않은 브랜드 자산 슬롯입니다.",
  },
} as const satisfies Record<string, ErrorCode>;
