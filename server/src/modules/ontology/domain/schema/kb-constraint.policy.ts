import type {
  KnowledgeConstraintView,
  KnowledgeReviewCandidate,
} from "../../ontology.facade";
import type { ReviewEntityRecord } from "../ontology-temporal.policy";

export interface RelationEdgeDigest {
  fromEntityKey: string;
  toEntityKey: string;
  relationType: string;
}

/**
 * 활성 TBox 점검 규칙을 기준으로 필수 관계 누락, 필수 필드 누락, 고아 보안 키를 탐지합니다.
 */
export function evaluateConstraintViolations(params: {
  entries: ReadonlyArray<ReviewEntityRecord>;
  relations: ReadonlyArray<RelationEdgeDigest>;
  constraints: ReadonlyArray<KnowledgeConstraintView>;
  asOf: Date;
}): KnowledgeReviewCandidate[] {
  const violations: KnowledgeReviewCandidate[] = [];
  const activeConstraints = params.constraints.filter((c) => c.enabled);
  if (activeConstraints.length === 0) return violations;

  const outgoingByKey = new Map<string, Set<string>>();
  const incomingByKey = new Map<string, Set<string>>();
  for (const rel of params.relations) {
    const outSet = outgoingByKey.get(rel.fromEntityKey) ?? new Set<string>();
    outSet.add(rel.relationType);
    outgoingByKey.set(rel.fromEntityKey, outSet);

    const inSet = incomingByKey.get(rel.toEntityKey) ?? new Set<string>();
    inSet.add(rel.relationType);
    incomingByKey.set(rel.toEntityKey, inSet);
  }

  // 만료된 항목은 현재 점검 대상에서 제외합니다.
  const currentEntries = params.entries.filter(
    (entry) => !entry.validTo || entry.validTo.getTime() >= params.asOf.getTime(),
  );

  for (const rule of activeConstraints) {
    const targets = currentEntries.filter(
      (entry) => rule.targetType === "*" || entry.domainGroup === rule.targetType,
    );

    if (rule.ruleKind === "required_relation") {
      const relationType =
        typeof rule.config.relationType === "string" ? rule.config.relationType.trim() : "";
      const direction = rule.config.direction === "incoming" ? "incoming" : "outgoing";
      if (!relationType) continue;

      for (const entry of targets) {
        const present =
          direction === "incoming"
            ? incomingByKey.get(entry.entityKey)
            : outgoingByKey.get(entry.entityKey);
        if (!present?.has(relationType)) {
          violations.push({
            kind: "missing_required_relation",
            severity: "warning",
            entityKeys: [entry.entityKey],
            title: entry.title,
            summary: `[${rule.label}] '${relationType}' 관계가 연결되어 있지 않습니다.`,
          });
        }
      }
      continue;
    }

    if (rule.ruleKind === "required_field") {
      const field = typeof rule.config.field === "string" ? rule.config.field.trim() : "";
      if (!field) continue;

      for (const entry of targets) {
        const raw = entry.attributes[field];
        const missing =
          raw === undefined ||
          raw === null ||
          (typeof raw === "string" && raw.trim().length === 0) ||
          (Array.isArray(raw) && raw.length === 0);
        if (missing) {
          violations.push({
            kind: "missing_required_field",
            severity: "warning",
            entityKeys: [entry.entityKey],
            title: entry.title,
            summary: `[${rule.label}] 필수 속성 '${field}' 값이 비어 있습니다.`,
          });
        }
      }
      continue;
    }

    if (rule.ruleKind === "orphan_warning") {
      const relationType =
        typeof rule.config.relationType === "string" ? rule.config.relationType.trim() : "";
      const direction = rule.config.direction === "outgoing" ? "outgoing" : "incoming";

      for (const entry of targets) {
        const present =
          direction === "incoming"
            ? incomingByKey.get(entry.entityKey)
            : outgoingByKey.get(entry.entityKey);
        const isOrphan = relationType ? !present?.has(relationType) : !present || present.size === 0;
        if (isOrphan) {
          violations.push({
            kind: "orphan_secret",
            severity: "info",
            entityKeys: [entry.entityKey],
            title: entry.title,
            summary: relationType
              ? `[${rule.label}] 연결된 '${relationType}' 관계가 없어 사용 여부를 확인하세요.`
              : `[${rule.label}] 연결된 관계가 없는 항목입니다.`,
          });
        }
      }
    }
  }

  violations.sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) ||
      a.entityKeys[0]!.localeCompare(b.entityKeys[0] ?? ""),
  );
  return violations;
}
