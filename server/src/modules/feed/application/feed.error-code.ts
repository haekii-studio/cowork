import type { ErrorCode } from "../../../shared/error/error-code";

export const FeedErrorCode = {
  POST_NOT_FOUND: {
    code: "FEED_POST_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "피드 게시물을 찾을 수 없습니다.",
  },
  MEDIA_NOT_FOUND: {
    code: "FEED_MEDIA_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 미디어 파일을 찾을 수 없습니다.",
  },
  UNSUPPORTED_MEDIA: {
    code: "FEED_UNSUPPORTED_MEDIA",
    httpStatus: 400,
    defaultMessage: "지원하지 않는 이미지 형식이거나 파일 크기가 초과되었습니다.",
  },
  LINK_PREVIEW_BLOCKED: {
    code: "FEED_LINK_PREVIEW_BLOCKED",
    httpStatus: 400,
    defaultMessage: "보안 정책상 내부 네트워크 또는 허용되지 않은 URL은 미리보기를 가져올 수 없습니다.",
  },
  LINK_PREVIEW_FAILED: {
    code: "FEED_LINK_PREVIEW_FAILED",
    httpStatus: 502,
    defaultMessage: "링크 메타데이터를 가져오지 못했습니다.",
  },
} as const satisfies Record<string, ErrorCode>;
