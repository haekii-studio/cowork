import type { ErrorCode } from "../../../shared/error/error-code";

export const CalendarErrorCode = {
  CALENDAR_NOT_FOUND: {
    code: "CALENDAR_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "캘린더를 찾을 수 없습니다.",
  },
  EVENT_NOT_FOUND: {
    code: "CALENDAR_EVENT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "일정을 찾을 수 없습니다.",
  },
  CALENDAR_ALREADY_EXISTS: {
    code: "CALENDAR_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "해당 범위의 캘린더가 이미 존재합니다.",
  },
  FORBIDDEN: {
    code: "CALENDAR_FORBIDDEN",
    httpStatus: 403,
    defaultMessage: "해당 캘린더에 대한 권한이 없습니다.",
  },
  READ_ONLY: {
    code: "CALENDAR_READ_ONLY",
    httpStatus: 403,
    defaultMessage: "읽기 전용 캘린더 또는 외부 일정은 수정·삭제할 수 없습니다.",
  },
  CANNOT_DELETE_DEFAULT: {
    code: "CALENDAR_CANNOT_DELETE_DEFAULT",
    httpStatus: 400,
    defaultMessage: "기본 캘린더는 삭제할 수 없습니다.",
  },
} as const satisfies Record<string, ErrorCode>;
