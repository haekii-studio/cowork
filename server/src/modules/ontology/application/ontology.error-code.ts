import type { ErrorCode } from "../../../shared/error/error-code";

export const OntologyErrorCode = {
  ENTITY_NOT_FOUND: {
    code: "ONTOLOGY_ENTITY_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "지식베이스 항목을 찾을 수 없습니다.",
  },
  ENTITY_ALREADY_EXISTS: {
    code: "ONTOLOGY_ENTITY_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "동일한 지식베이스 ID가 이미 존재합니다.",
  },
  REVISION_NOT_FOUND: {
    code: "ONTOLOGY_REVISION_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 리비전 번호를 찾을 수 없습니다.",
  },
  BROKEN_REFERENCE: {
    code: "ONTOLOGY_BROKEN_REFERENCE",
    httpStatus: 400,
    defaultMessage: "참조 대상 지식베이스 항목이 존재하지 않습니다.",
  },
  SCHEMA_TYPE_NOT_FOUND: {
    code: "KB_SCHEMA_TYPE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 지식 유형을 찾을 수 없습니다.",
  },
  SCHEMA_TYPE_ALREADY_EXISTS: {
    code: "KB_SCHEMA_TYPE_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "동일한 지식 유형 슬러그가 이미 존재합니다.",
  },
  RELATION_TYPE_NOT_FOUND: {
    code: "KB_RELATION_TYPE_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 관계 유형을 찾을 수 없습니다.",
  },
  RELATION_TYPE_ALREADY_EXISTS: {
    code: "KB_RELATION_TYPE_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "동일한 관계 키가 이미 존재합니다.",
  },
  CONSTRAINT_NOT_FOUND: {
    code: "KB_CONSTRAINT_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 점검 규칙을 찾을 수 없습니다.",
  },
  CONSTRAINT_ALREADY_EXISTS: {
    code: "KB_CONSTRAINT_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "동일한 규칙 코드가 이미 존재합니다.",
  },
  PROPOSAL_NOT_FOUND: {
    code: "KB_PROPOSAL_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 변경 제안을 찾을 수 없습니다.",
  },
  PROPOSAL_ALREADY_DECIDED: {
    code: "KB_PROPOSAL_ALREADY_DECIDED",
    httpStatus: 409,
    defaultMessage: "이미 승인 또는 반려된 변경 제안입니다.",
  },
} as const satisfies Record<string, ErrorCode>;
