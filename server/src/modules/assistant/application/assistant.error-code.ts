import type { ErrorCode } from "../../../shared/error/error-code";

export const AssistantErrorCode = {
  LLM_NOT_CONFIGURED: {
    code: "ASSISTANT_LLM_NOT_CONFIGURED",
    httpStatus: 400,
    defaultMessage:
      "활성 AI 모델이 설정되지 않았습니다. 운영자 메뉴의 'AI 모델 설정'에서 API 키와 모델을 등록하거나 환경변수(FELLOW_LLM_* 또는 COWORK_LLM_* · COOP_LLM_* · DEN_LLM_*)를 설정해 주세요.",
  },
  PROVIDER_NOT_FOUND: {
    code: "ASSISTANT_PROVIDER_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "LLM 프로바이더 설정을 찾을 수 없습니다.",
  },
  THREAD_NOT_FOUND: {
    code: "ASSISTANT_THREAD_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "대화 스레드를 찾을 수 없습니다.",
  },
  MEMORY_NOT_FOUND: {
    code: "ASSISTANT_MEMORY_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "개인 기억 항목을 찾을 수 없습니다.",
  },
  APPROVAL_NOT_FOUND: {
    code: "ASSISTANT_APPROVAL_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "승인 요청을 찾을 수 없습니다.",
  },
  APPROVAL_ALREADY_DECIDED: {
    code: "ASSISTANT_APPROVAL_ALREADY_DECIDED",
    httpStatus: 409,
    defaultMessage: "이미 처리 완료된 승인 요청입니다.",
  },
  EQUIPMENT_NOT_FOUND: {
    code: "ASSISTANT_EQUIPMENT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "장착할 마켓스토어 항목을 찾을 수 없습니다.",
  },
  EQUIPMENT_UNSUPPORTED: {
    code: "ASSISTANT_EQUIPMENT_UNSUPPORTED",
    httpStatus: 422,
    defaultMessage:
      "등록된 스킬이나 원격 MCP가 없어 에이전트에 연결할 수 없습니다. 구성 요소에서 스킬이나 MCP를 추가해 보세요.",
  },
  RUNTIME_FAILED: {
    code: "ASSISTANT_RUNTIME_FAILED",
    httpStatus: 502,
    defaultMessage: "LLM 런타임 응답 생성 중 오류가 발생했습니다.",
  },
  BOT_NOT_FOUND: {
    code: "ASSISTANT_BOT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 에이전트를 찾을 수 없습니다.",
  },
  BOT_FORBIDDEN: {
    code: "ASSISTANT_BOT_FORBIDDEN",
    httpStatus: 403,
    defaultMessage: "이 에이전트를 생성하거나 수정할 권한이 없습니다.",
  },
  ROUTINE_NOT_FOUND: {
    code: "ASSISTANT_ROUTINE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "실행할 에이전트 루틴을 찾을 수 없습니다.",
  },
  QUOTA_EXCEEDED: {
    code: "ASSISTANT_QUOTA_EXCEEDED",
    httpStatus: 429,
    defaultMessage: "이번 달 회사 공용 AI 토큰 한도를 초과했습니다. 관리자에게 한도 조정을 요청하세요.",
  },
} as const satisfies Record<string, ErrorCode>;
