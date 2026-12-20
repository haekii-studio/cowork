import type { ErrorCode } from "../../../shared/error/error-code";

export const MessagingErrorCode = {
  ROOM_NOT_FOUND: {
    code: "MESSAGING_ROOM_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "대화방을 찾을 수 없거나 접근 권한이 없습니다.",
  },
  ROOM_FORBIDDEN: {
    code: "MESSAGING_ROOM_FORBIDDEN",
    httpStatus: 403,
    defaultMessage: "이 대화방에서 요청한 작업을 수행할 권한이 없습니다.",
  },
  TARGET_USER_NOT_FOUND: {
    code: "MESSAGING_TARGET_USER_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "대화 상대를 찾을 수 없습니다.",
  },
  TARGET_BOT_NOT_FOUND: {
    code: "MESSAGING_TARGET_BOT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "선택한 봇을 찾을 수 없거나 접근 권한이 없습니다.",
  },
  MESSAGE_NOT_FOUND: {
    code: "MESSAGING_MESSAGE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "메시지를 찾을 수 없습니다.",
  },
  MESSAGE_FORBIDDEN: {
    code: "MESSAGING_MESSAGE_FORBIDDEN",
    httpStatus: 403,
    defaultMessage: "본인이 작성한 메시지만 삭제할 수 있습니다.",
  },
  ATTACHMENT_NOT_FOUND: {
    code: "MESSAGING_ATTACHMENT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "첨부 파일을 찾을 수 없습니다.",
  },
  ATTACHMENT_INVALID: {
    code: "MESSAGING_ATTACHMENT_INVALID",
    httpStatus: 400,
    defaultMessage: "유효하지 않은 첨부 파일 요청입니다.",
  },
  APPROVAL_NOT_FOUND: {
    code: "MESSAGING_APPROVAL_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "승인 요청을 찾을 수 없습니다.",
  },
  APPROVAL_ALREADY_DECIDED: {
    code: "MESSAGING_APPROVAL_ALREADY_DECIDED",
    httpStatus: 409,
    defaultMessage: "이미 처리 완료된 승인 요청입니다.",
  },
  SCHEDULE_NOT_FOUND: {
    code: "MESSAGING_SCHEDULE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "예약 일정을 찾을 수 없습니다.",
  },
  MEMBER_NOT_FOUND: {
    code: "MESSAGING_MEMBER_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "대화방 참여자를 찾을 수 없습니다.",
  },
} as const satisfies Record<string, ErrorCode>;
