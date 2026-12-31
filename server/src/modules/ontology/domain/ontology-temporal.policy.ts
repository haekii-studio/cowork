import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type {
  KnowledgeReviewCandidate,
  OntologyDomainGroup,
  OntologyStatus,
  PinnedKnowledgeIndexItem,
} from "../ontology.facade";

const DOMAIN_GROUP_LABEL: Record<string, string> = {
  hosts: "서버",
  services: "서비스",
  domains: "도메인",
  accounts: "계정",
  secrets: "보안 키",
  products: "제품",
  policies: "정책",
  roles: "역할",
  glossary: "용어",
  hr: "인사",
  vendors: "외부 벤더",
};

export interface ReviewEntityRecord {
  entityKey: string;
  domainGroup: OntologyDomainGroup;
  title: string;
  summary: string;
  status: OntologyStatus;
  attributes: Record<string, unknown>;
  validFrom: Date | null;
  validTo: Date | null;
}

/**
 * ISO 날짜/일시 문자열을 Date로 해석합니다. yyyy-MM-dd는 UTC 자정 기준으로 통일합니다.
 */
export function parseIsoDateOrNull(raw: string | null | undefined): Date | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00.000Z` : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainRuleViolation(`날짜 형식이 올바르지 않습니다: '${raw}'`, [
      { field: "validity", message: "ISO 8601 날짜(예: 2026-12-31) 형식으로 입력하세요." },
    ]);
  }
  return parsed;
}

/**
 * 유효 기간 불변식(valid_to >= valid_from)을 검증합니다.
 */
export function assertValidDateRange(validFrom: Date | null, validTo: Date | null): void {
  if (validFrom && validTo && validTo.getTime() < validFrom.getTime()) {
    throw new DomainRuleViolation("만료일은 적용일보다 빠를 수 없습니다.", [
      { field: "validTo", message: "만료일을 적용일 이후 날짜로 지정하세요." },
    ]);
  }
}

/**
 * 교체(supersede) 시 기존 항목이 닫히는 시각과 신규 항목이 시작되는 시각을 겹침 없이 계산합니다.
 */
export function computeSupersedeWindow(
  oldValidFrom: Date | null,
  effectiveFrom: Date,
): { oldValidTo: Date; newValidFrom: Date } {
  if (oldValidFrom && effectiveFrom.getTime() < oldValidFrom.getTime()) {
    throw new DomainRuleViolation("교체 적용일이 기존 항목의 적용일보다 빠를 수 없습니다.", [
      { field: "effectiveFrom", message: "기존 항목 적용일 이후 날짜를 선택하세요." },
    ]);
  }
  const oldValidTo =
    oldValidFrom && effectiveFrom.getTime() === oldValidFrom.getTime()
      ? oldValidFrom
      : new Date(effectiveFrom.getTime() - 1);
  return { oldValidTo, newValidFrom: effectiveFrom };
}

export function isEntityValidAt(
  validFrom: Date | null,
  validTo: Date | null,
  asOf: Date,
): boolean {
  const ts = asOf.getTime();
  if (validFrom && validFrom.getTime() > ts) return false;
  if (validTo && validTo.getTime() < ts) return false;
  return true;
}

export function classifyValidity(
  validFrom: Date | null,
  validTo: Date | null,
  asOf: Date,
): "active" | "scheduled" | "expired" {
  const ts = asOf.getTime();
  if (validTo && validTo.getTime() < ts) return "expired";
  if (validFrom && validFrom.getTime() > ts) return "scheduled";
  return "active";
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

function stableJsonDigest(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJsonDigest).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJsonDigest(v)}`).join(",")}}`;
}

function rangesOverlap(
  aFrom: Date | null,
  aTo: Date | null,
  bFrom: Date | null,
  bTo: Date | null,
): boolean {
  const aStart = aFrom?.getTime() ?? Number.NEGATIVE_INFINITY;
  const aEnd = aTo?.getTime() ?? Number.POSITIVE_INFINITY;
  const bStart = bFrom?.getTime() ?? Number.NEGATIVE_INFINITY;
  const bEnd = bTo?.getTime() ?? Number.POSITIVE_INFINITY;
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * 주간 자동 점검용 중복·상충·만료 임박 후보를 순수 계산으로 탐지합니다(자동 삭제 없음).
 */
export function detectKnowledgeReviewCandidates(
  entries: ReadonlyArray<ReviewEntityRecord>,
  asOf: Date,
  expiringWithinDays: number,
): {
  duplicates: KnowledgeReviewCandidate[];
  conflicts: KnowledgeReviewCandidate[];
  expiringSoon: KnowledgeReviewCandidate[];
} {
  const duplicates: KnowledgeReviewCandidate[] = [];
  const conflicts: KnowledgeReviewCandidate[] = [];
  const expiringSoon: KnowledgeReviewCandidate[] = [];

  const horizonMs = asOf.getTime() + Math.max(1, expiringWithinDays) * 86_400_000;
  const nonExpired = entries.filter((e) => !e.validTo || e.validTo.getTime() >= asOf.getTime());

  // 1. 만료 임박 항목 (현재 유효하며 expiringWithinDays 이내 만료 예정)
  for (const entry of nonExpired) {
    if (!entry.validTo) continue;
    const endTs = entry.validTo.getTime();
    if (endTs >= asOf.getTime() && endTs <= horizonMs) {
      expiringSoon.push({
        kind: "expiring_soon",
        severity: endTs - asOf.getTime() <= 3 * 86_400_000 ? "warning" : "info",
        entityKeys: [entry.entityKey],
        title: entry.title,
        summary: `만료 예정일(${entry.validTo.toISOString().slice(0, 10)})이 다가와 갱신 또는 종료 확인이 필요해요.`,
        validTo: entry.validTo.toISOString(),
      });
    }
  }
  expiringSoon.sort((a, b) => (a.validTo ?? "").localeCompare(b.validTo ?? ""));

  // 2. 동일 유형·동일 정규화 제목 기준 중복·상충 탐지
  const groups = new Map<string, ReviewEntityRecord[]>();
  for (const entry of nonExpired) {
    const normTitle = normalizeTitle(entry.title);
    if (!normTitle) continue;
    const bucketKey = `${entry.domainGroup}::${normTitle}`;
    const list = groups.get(bucketKey);
    if (list) list.push(entry);
    else groups.set(bucketKey, [entry]);
  }

  for (const group of groups.values()) {
    if (group.length < 2) continue;

    // 유효 기간이 서로 겹치는 쌍만 대상으로 중복/상충을 판별합니다.
    const overlapping: ReviewEntityRecord[] = [];
    for (let i = 0; i < group.length; i++) {
      const a = group[i]!;
      const hasOverlap = group.some(
        (b, j) => i !== j && rangesOverlap(a.validFrom, a.validTo, b.validFrom, b.validTo),
      );
      if (hasOverlap) overlapping.push(a);
    }
    if (overlapping.length < 2) continue;

    const digests = new Set(overlapping.map((item) => stableJsonDigest(item.attributes)));
    const keys = overlapping.map((item) => item.entityKey).sort();
    const sampleTitle = overlapping[0]!.title;

    if (digests.size === 1) {
      duplicates.push({
        kind: "duplicate",
        severity: "info",
        entityKeys: keys,
        title: sampleTitle,
        summary: `동일한 이름과 속성을 가진 유효 항목이 ${keys.length}건 겹쳐 있어요. 하나로 병합하는 것을 권장해요.`,
      });
    } else {
      conflicts.push({
        kind: "conflict",
        severity: "warning",
        entityKeys: keys,
        title: sampleTitle,
        summary: `동일한 이름의 유효 항목 ${keys.length}건의 내용이 서로 달라요. 최신 기준으로 교체(만료일 마감) 정리를 권장해요.`,
      });
    }
  }

  duplicates.sort((a, b) => a.title.localeCompare(b.title, "ko"));
  conflicts.sort((a, b) => a.title.localeCompare(b.title, "ko"));

  return { duplicates, conflicts, expiringSoon };
}

/**
 * 에이전트 매 턴 상시 주입용 10~20줄 핵심(pinned) 요약 목차 마크다운을 생성합니다.
 * TBox 메타가 주어지면 상단에 허용 유형·관계 2줄 헤더를 포함합니다.
 */
export function buildPinnedSummaryMarkdown(
  items: ReadonlyArray<PinnedKnowledgeIndexItem>,
  asOf: Date,
  totalPinnedCount: number,
  tboxSummary?: {
    entityTypes: ReadonlyArray<{ slug: string; keyPrefix: string; label?: string }>;
    relationTypes: ReadonlyArray<{ key: string }>;
  },
): string {
  if (items.length === 0 && !tboxSummary) return "";
  const dateLabel = asOf.toISOString().slice(0, 10);
  const header =
    totalPinnedCount > items.length
      ? `## 핵심 지식베이스 목차 (상위 ${items.length}/${totalPinnedCount}건 · 기준 ${dateLabel})`
      : `## 핵심 지식베이스 목차 (${items.length}건 · 기준 ${dateLabel})`;

  const lines: string[] = [header];
  if (tboxSummary && (tboxSummary.entityTypes.length > 0 || tboxSummary.relationTypes.length > 0)) {
    const typeList = tboxSummary.entityTypes.map((t) => `${t.slug}(${t.keyPrefix})`).join(", ");
    const relList = tboxSummary.relationTypes.map((r) => r.key).join(", ");
    lines.push(`[TBox] 유형: ${typeList || "-"}`);
    lines.push(`[TBox] 관계: ${relList || "-"}`);
  }

  const labelBySlug = new Map<string, string>();
  for (const t of tboxSummary?.entityTypes ?? []) {
    if (t.label) labelBySlug.set(t.slug, t.label);
  }

  for (const item of items) {
    const label = labelBySlug.get(item.domainGroup) ?? DOMAIN_GROUP_LABEL[item.domainGroup] ?? item.domainGroup;
    const rels =
      item.keyRelations.length > 0 ? ` → ${item.keyRelations.slice(0, 3).join(", ")}` : "";
    lines.push(`- \`${item.entityKey}\` [${label}] ${item.title}${rels}`);
  }

  return lines.join("\n");
}
