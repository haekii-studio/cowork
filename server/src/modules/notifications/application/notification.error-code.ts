import type { ErrorCode } from "../../../shared/error/error-code";

export const NotificationErrorCode = {
  NOT_FOUND: {
    code: "NOTIFICATION_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "알림을 찾을 수 없습니다.",
  },
  RECIPIENTS_REQUIRED: {
    code: "NOTIFICATION_RECIPIENTS_REQUIRED",
    httpStatus: 400,
    defaultMessage: "수신자(userIds 또는 groupIds)를 최소 1명 이상 지정해야 합니다.",
  },
} as const satisfies Record<string, ErrorCode>;
