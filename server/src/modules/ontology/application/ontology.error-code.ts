import type { ErrorCode } from "../../../shared/error/error-code";

export const OntologyErrorCode = {
  ENTITY_NOT_FOUND: {
    code: "ONTOLOGY_ENTITY_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "레이어 1 온톨로지 엔티티를 찾을 수 없습니다.",
  },
  ENTITY_ALREADY_EXISTS: {
    code: "ONTOLOGY_ENTITY_ALREADY_EXISTS",
    httpStatus: 409,
    defaultMessage: "동일한 레이어 1 ID가 이미 존재합니다.",
  },
  REVISION_NOT_FOUND: {
    code: "ONTOLOGY_REVISION_NOT_FOUND",
    httpStatus: 404,
    defaultMessage: "요청한 리비전 번호를 찾을 수 없습니다.",
  },
  BROKEN_REFERENCE: {
    code: "ONTOLOGY_BROKEN_REFERENCE",
    httpStatus: 400,
    defaultMessage: "참조 대상 레이어 1 엔티티가 존재하지 않습니다.",
  },
} as const satisfies Record<string, ErrorCode>;
