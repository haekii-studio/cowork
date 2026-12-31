import { COWORK_ICONS, type IconName } from "@/shared/config/icons";
import type {
  KnowledgeConstraintRuleKind,
  KnowledgeEntityTypeView,
  KnowledgeProposalKind,
  KnowledgeProposalStatus,
  KnowledgeSchemaView,
  KnowledgeSourceChannel,
  KnowledgeViolationKind,
  OntologyEntitySummary,
  OntologyStatus,
  OntologyValidityFilter,
} from "@/shared/api/types";

export const knowledgeQueryKeys = {
  root: ["ontology"] as const,
  schema: ["ontology", "schema"] as const,
  stats: (asOf?: string) => ["ontology", "stats", asOf ?? "now"] as const,
  pinnedSummary: (asOf?: string) => ["ontology", "pinned-summary", asOf ?? "now"] as const,
  reviewCandidates: (asOf?: string) => ["ontology", "review-candidates", asOf ?? "now"] as const,
  proposals: (status?: KnowledgeProposalStatus | "all") =>
    ["ontology", "proposals", status ?? "all"] as const,
  globalRevisions: (limit = 50) => ["ontology", "global-revisions", limit] as const,
  list: (params: Record<string, unknown>) => ["ontology", "entities", params] as const,
  detail: (entityKey: string) => ["ontology", "entity", entityKey] as const,
  impact: (entityKey: string) => ["ontology", "impact", entityKey] as const,
  revisions: (entityKey: string) => ["ontology", "revisions", entityKey] as const,
};

export type KnowledgeItemFilter = "active" | "needs-review" | "scheduled" | "expired";

export const KNOWLEDGE_STATUS_LABELS: Record<OntologyStatus, string> = {
  verified: "승인됨",
  inferred: "자동 추출",
  "needs-review": "검토 대기",
};

export const KNOWLEDGE_CHANGE_TYPE_LABELS: Record<string, string> = {
  created: "생성",
  updated: "수정",
  status_changed: "상태 변경",
  imported: "가져오기",
  rolled_back: "롤백",
  proposed: "변경 제안",
  deleted: "삭제",
  superseded: "교체 마감",
};

export const KNOWLEDGE_SOURCE_CHANNEL_LABELS: Record<KnowledgeSourceChannel, string> = {
  web: "웹",
  mcp: "외부 MCP",
  assistant: "채팅 비서",
  system: "시스템",
};

export const KNOWLEDGE_PROPOSAL_STATUS_LABELS: Record<KnowledgeProposalStatus, string> = {
  pending: "대기 중",
  approved: "승인됨",
  rejected: "반려됨",
};

export const KNOWLEDGE_PROPOSAL_KIND_LABELS: Record<KnowledgeProposalKind, string> = {
  create: "신규 추가",
  update: "내용 수정",
  supersede: "무중단 교체",
};

export const KNOWLEDGE_CONSTRAINT_RULE_LABELS: Record<KnowledgeConstraintRuleKind, string> = {
  no_raw_secret: "보안 키 실물 차단",
  required_relation: "필수 관계 연결",
  required_field: "필수 필드 입력",
  orphan_warning: "미연결 항목 경고",
  expiring_soon: "만료 임박 알림",
};

export const KNOWLEDGE_VIOLATION_LABELS: Record<KnowledgeViolationKind, string> = {
  missing_required_relation: "필수 관계 누락",
  missing_required_field: "필수 필드 누락",
  orphan_secret: "미연결 보안 키",
};

export const KNOWLEDGE_ASSET_TYPE_LABELS: Record<string, string> = {
  app: "업무 앱",
  guide: "상시 규칙",
  skill: "스킬",
  mcp: "MCP",
  bundle: "추천 팩",
  feed_source: "공개 피드",
};

export const KNOWLEDGE_ATTRIBUTE_LABELS: Record<string, string> = {
  name: "이름",
  title: "제목",
  domain: "도메인",
  provider: "제공자",
  repo: "저장소",
  visibility: "공개 범위",
  owner: "담당 역할",
  policies: "적용 정책",
  scope: "적용 범위",
  rule: "핵심 규칙",
  email: "이메일",
  org: "소속",
  purpose: "용도",
  env: "환경변수 이름",
  stored_in: "보관 위치",
  term: "용어",
  meaning: "정의",
  approves: "승인 권한",
  description: "설명",
  url: "주소",
  notes: "비고",
  note: "메모",
  host: "호스트",
  ip: "IP 주소",
  region: "리전",
  runtime: "런타임",
  relations: "의미 관계",
  documentation: "문서 본문",
  summary: "요약",
  pinned: "핵심 항목",
  validFrom: "적용일",
  validTo: "만료일",
  attributes: "상세 속성",
};

const ICON_NAME_SET = new Set<string>(Object.keys(COWORK_ICONS));

/** 0032 SQL 시드의 `solar:*` 전체 Iconify 이름을 앱 `COWORK_ICONS` 단축 키로 매핑합니다. */
const SOLAR_ICON_ALIASES: Record<string, IconName> = {
  "solar:server-square-linear": "server",
  "solar:widget-4-linear": "widget-4",
  "solar:box-linear": "layers",
  "solar:global-linear": "globe",
  "solar:user-id-linear": "user-id",
  "solar:key-minimalistic-linear": "key",
  "solar:shield-check-linear": "shield",
  "solar:users-group-rounded-linear": "users",
  "solar:book-2-linear": "document",
  "solar:card-2-linear": "user",
  "solar:buildings-2-linear": "buildings",
  "solar:document-text-linear": "document",
};

export function resolveSafeIconName(
  raw: string | null | undefined,
  fallback: IconName = "database",
): IconName {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (ICON_NAME_SET.has(trimmed)) return trimmed as IconName;
  const aliased = SOLAR_ICON_ALIASES[trimmed];
  if (aliased) return aliased;
  if (trimmed.startsWith("solar:")) {
    const normalized = trimmed
      .slice("solar:".length)
      .replace(/-(?:linear|duotone|bold|outline)$/, "");
    if (ICON_NAME_SET.has(normalized)) return normalized as IconName;
  }
  return fallback;
}

export function resolveEntityTypeMeta(
  schema: KnowledgeSchemaView | undefined,
  slug: string,
): KnowledgeEntityTypeView | undefined {
  return schema?.entityTypes.find((item) => item.slug === slug);
}

export function resolveEntityTypeLabel(schema: KnowledgeSchemaView | undefined, slug: string): string {
  return resolveEntityTypeMeta(schema, slug)?.label ?? slug;
}

export function resolveRelationLabel(
  schema: KnowledgeSchemaView | undefined,
  relationKey: string,
  fallback?: string,
): string {
  if (fallback) return fallback;
  const matched = schema?.relationTypes.find((item) => item.key === relationKey);
  if (matched) return matched.label;
  return relationKey;
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * TBox `kb_entity_types.keyPrefix`에서 동적 식별자 판별 정규식을 생성합니다.
 * 스키마 로딩 전에도 기본 도트 식별자(`prefix.name`)는 안전하게 매칭합니다.
 */
export function buildEntityKeyRegex(schema: KnowledgeSchemaView | undefined): RegExp {
  const prefixes = (schema?.entityTypes ?? [])
    .map((item) => item.keyPrefix)
    .filter((prefix) => prefix.length > 0)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegexLiteral);
  if (prefixes.length === 0) {
    return /^[a-z][a-z0-9_-]*\.[a-z0-9._-]+$/;
  }
  return new RegExp(`^(?:${prefixes.join("|")})[a-z0-9._-]+$`);
}

export interface ExplicitRelationEntry {
  relationType: string;
  toEntityKey: string;
}

export function extractExplicitRelations(attributes: Record<string, unknown>): ExplicitRelationEntry[] {
  const raw = attributes.relations;
  if (!Array.isArray(raw)) return [];
  const entries: ExplicitRelationEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const relationType = typeof obj.relationType === "string" ? obj.relationType.trim() : "";
    const toEntityKey = typeof obj.toEntityKey === "string" ? obj.toEntityKey.trim() : "";
    if (relationType || toEntityKey) {
      entries.push({ relationType, toEntityKey });
    }
  }
  return entries;
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

export function formatValidityRange(
  validFrom?: string | null,
  validTo?: string | null,
): string | null {
  const from = toDateInputValue(validFrom);
  const to = toDateInputValue(validTo);
  if (!from && !to) return null;
  if (from && to) return `${from} ~ ${to}`;
  if (from) return `${from}부터`;
  return `~ ${to}까지`;
}

export function resolveItemValidityBadge(
  item: Pick<OntologyEntitySummary, "validFrom" | "validTo">,
  asOfIso?: string,
): "active" | "scheduled" | "expired" {
  const refMs = asOfIso ? new Date(`${asOfIso}T00:00:00.000Z`).getTime() : Date.now();
  if (item.validTo && new Date(item.validTo).getTime() < refMs) return "expired";
  if (item.validFrom && new Date(item.validFrom).getTime() > refMs) return "scheduled";
  return "active";
}

export function buildFilterQueryParams(
  filter: KnowledgeItemFilter,
): { validity?: OntologyValidityFilter; status?: OntologyStatus } {
  switch (filter) {
    case "needs-review":
      return { validity: "all", status: "needs-review" };
    case "scheduled":
      return { validity: "scheduled" };
    case "expired":
      return { validity: "expired" };
    case "active":
    default:
      return { validity: "active" };
  }
}

export function getKnowledgeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
