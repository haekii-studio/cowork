import type {
  OntologyDomainGroup,
  OntologyEntitySummary,
  OntologyStatus,
  OntologyValidityFilter,
} from "@/shared/api/types";
import type { IconName } from "@/shared/config/icons";

export const knowledgeQueryKeys = {
  root: ["ontology"] as const,
  stats: (asOf?: string) => ["ontology", "stats", asOf ?? "now"] as const,
  pinnedSummary: (asOf?: string) => ["ontology", "pinned-summary", asOf ?? "now"] as const,
  reviewCandidates: (asOf?: string) => ["ontology", "review-candidates", asOf ?? "now"] as const,
  globalRevisions: (limit = 50) => ["ontology", "global-revisions", limit] as const,
  list: (params: Record<string, unknown>) => ["ontology", "entities", params] as const,
  detail: (entityKey: string) => ["ontology", "entity", entityKey] as const,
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
};

export const KNOWLEDGE_DOMAIN_OPTIONS: ReadonlyArray<{
  value: OntologyDomainGroup;
  label: string;
  keyPrefix: string;
  icon: IconName;
  template: Record<string, unknown>;
}> = [
  {
    value: "products",
    label: "제품",
    keyPrefix: "product.",
    icon: "grid",
    template: { name: "", repo: "team/project", visibility: "private" },
  },
  {
    value: "domains",
    label: "도메인",
    keyPrefix: "infra.domain.",
    icon: "link",
    template: { domain: "app.example.org", provider: "Cloudflare" },
  },
  {
    value: "accounts",
    label: "계정",
    keyPrefix: "infra.account.",
    icon: "user",
    template: { org: "", email: "" },
  },
  {
    value: "secrets",
    label: "보안 키",
    keyPrefix: "secret.",
    icon: "lock",
    template: { env: "SAMPLE_API_KEY", stored_in: ["비밀 금고"] },
  },
  {
    value: "policies",
    label: "정책",
    keyPrefix: "policy.",
    icon: "shield",
    template: { title: "", rule: "" },
  },
  {
    value: "roles",
    label: "역할",
    keyPrefix: "role.",
    icon: "users",
    template: { name: "", approves: [] },
  },
  {
    value: "glossary",
    label: "용어",
    keyPrefix: "glossary.",
    icon: "document",
    template: { term: "", meaning: "" },
  },
  {
    value: "hr",
    label: "인사",
    keyPrefix: "hr.",
    icon: "calendar",
    template: { title: "", note: "" },
  },
];

export const KNOWLEDGE_DOMAIN_MAP = new Map(
  KNOWLEDGE_DOMAIN_OPTIONS.map((opt) => [opt.value, opt]),
);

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
};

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
