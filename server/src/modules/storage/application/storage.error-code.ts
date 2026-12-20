import type { ErrorCode } from "../../../shared/error/error-code";

export const StorageErrorCode = {
  FILE_NOT_FOUND: {
    code: "STORAGE_FILE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "파일을 찾을 수 없습니다.",
  },
  FILE_ACCESS_DENIED: {
    code: "STORAGE_FILE_ACCESS_DENIED",
    httpStatus: 403,
    defaultMessage: "다른 인앱 소속 파일에는 접근할 수 없습니다.",
  },
  FILE_TOO_LARGE: {
    code: "STORAGE_FILE_TOO_LARGE",
    httpStatus: 413,
    defaultMessage: "파일 크기가 허용 한도(10MB)를 초과했습니다.",
  },
} as const satisfies Record<string, ErrorCode>;
