import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import { scanSecretsInValue } from "../../../shared/domain/secret-scanner";
import type {
  OntologyDomainGroup,
  OntologyNamespace,
  OntologyStatus,
} from "../ontology.facade";

const LAYER1_KEY_REGEX = /^[a-z][a-z0-9-]*\.[a-z0-9-]+(\.[a-z0-9-]+)*$/;
const RELATION_TYPE_REGEX = /^[a-z][a-z0-9_]{1,63}$/;
const ENV_VAR_REGEX = /^[A-Z][A-Z0-9_]+$/;
const REPO_SLUG_REGEX = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;

const FORBIDDEN_SECRET_FIELDS = [
  "value",
  "secretValue",
  "plainValue",
  "rawToken",
  "password",
] as const;

export interface ExtractedRelation {
  toEntityKey: string;
  relationType: string;
  sourceField: string;
}

export interface EntityTypeConstraintMeta {
  slug: string;
  namespace: string;
  keyPrefix: string;
  requiredFields: ReadonlyArray<string>;
  invariantCode: string | null;
}

const NAMESPACE_FOR_CORE_GROUP: Record<string, OntologyNamespace> = {
  hosts: "infra",
  services: "service",
  domains: "infra",
  accounts: "infra",
  secrets: "secret",
  products: "product",
  policies: "policy",
  roles: "role",
  glossary: "glossary",
  hr: "hr",
  vendors: "vendor",
};

export function inferNamespaceFromKey(entityKey: string): OntologyNamespace {
  const match = /^([a-z][a-z0-9-]*)\.[a-z0-9-]+(\.[a-z0-9-]+)*$/.exec(entityKey);
  if (!match || !match[1]) {
    throw new DomainRuleViolation(`지식베이스 ID 형식이 올바르지 않습니다: '${entityKey}'`, [
      {
        field: "entityKey",
        message: "<namespace>.<slug> 형식(영문 소문자·숫자·하이픈)이어야 합니다.",
      },
    ]);
  }
  return match[1] as OntologyNamespace;
}

export function validateOntologyAttributes(params: {
  entityKey: string;
  domainGroup: OntologyDomainGroup;
  attributes: Record<string, unknown>;
  entityTypeMeta?: EntityTypeConstraintMeta | null;
  skipKeyPrefixCheck?: boolean;
}): void {
  const namespace = inferNamespaceFromKey(params.entityKey);
  const expectedNs = params.entityTypeMeta?.namespace ?? NAMESPACE_FOR_CORE_GROUP[params.domainGroup];
  if (expectedNs && namespace !== expectedNs) {
    throw new DomainRuleViolation(
      `유형 '${params.domainGroup}'은(는) '${expectedNs}.*' 네임스페이스여야 합니다.`,
      [{ field: "entityKey", message: `'${expectedNs}.'로 시작하는 ID를 사용하세요.` }],
    );
  }
  if (
    !params.skipKeyPrefixCheck &&
    params.entityTypeMeta?.keyPrefix &&
    !params.entityKey.startsWith(params.entityTypeMeta.keyPrefix)
  ) {
    throw new DomainRuleViolation(
      `유형 '${params.domainGroup}'의 ID는 '${params.entityTypeMeta.keyPrefix}' 접두어로 시작해야 합니다.`,
      [{ field: "entityKey", message: `'${params.entityTypeMeta.keyPrefix}<slug>' 형식을 사용하세요.` }],
    );
  }

  // 시크릿 실물 유출 차단 스캔은 커스텀 설정과 무관하게 항상 강제합니다.
  const secretFindings = scanSecretsInValue(params.attributes);
  if (secretFindings.length > 0) {
    throw new DomainRuleViolation(
      "지식베이스 속성에 실제 시크릿 값으로 의심되는 문자열이 포함되어 저장을 차단했습니다.",
      secretFindings.map((f) => ({ field: "attributes", message: f.message })),
    );
  }

  const attrs = params.attributes;
  const errors: Array<{ field: string; message: string }> = [];

  const enforceNoRawSecret =
    params.domainGroup === "secrets" ||
    params.entityTypeMeta?.invariantCode === "secret_no_raw_value";

  if (enforceNoRawSecret) {
    for (const forbidden of FORBIDDEN_SECRET_FIELDS) {
      if (forbidden in attrs) {
        errors.push({
          field: `attributes.${forbidden}`,
          message: "실제 시크릿 값 필드는 구조적으로 저장할 수 없습니다.",
        });
      }
    }
  }

  // 명시적 1급 관계 배열(attributes.relations) 형식 검증
  if (attrs.relations !== undefined) {
    if (!Array.isArray(attrs.relations)) {
      errors.push({
        field: "attributes.relations",
        message: "관계 목록(relations)은 { relationType, toEntityKey } 배열이어야 합니다.",
      });
    } else {
      for (const item of attrs.relations) {
        if (!item || typeof item !== "object") {
          errors.push({
            field: "attributes.relations",
            message: "관계 항목은 객체여야 합니다.",
          });
          continue;
        }
        const entry = item as Record<string, unknown>;
        if (typeof entry.relationType !== "string" || !RELATION_TYPE_REGEX.test(entry.relationType)) {
          errors.push({
            field: "attributes.relations",
            message: `관계 유형 키 형식이 올바르지 않습니다: '${String(entry.relationType ?? "")}'`,
          });
        }
        if (typeof entry.toEntityKey !== "string" || !LAYER1_KEY_REGEX.test(entry.toEntityKey)) {
          errors.push({
            field: "attributes.relations",
            message: `관계 대상 ID 형식이 올바르지 않습니다: '${String(entry.toEntityKey ?? "")}'`,
          });
        }
      }
    }
  }

  switch (params.domainGroup) {
    case "hosts": {
      if (!params.entityKey.startsWith("infra.host.")) {
        errors.push({ field: "entityKey", message: "서버 ID는 'infra.host.<slug>' 형식이어야 합니다." });
      }
      if (typeof attrs.hostname !== "string" || attrs.hostname.trim().length === 0) {
        errors.push({ field: "attributes.hostname", message: "호스트명(hostname)이 필요합니다." });
      }
      break;
    }
    case "services": {
      if (typeof attrs.name !== "string" || attrs.name.trim().length === 0) {
        errors.push({ field: "attributes.name", message: "서비스 이름(name)이 필요합니다." });
      }
      break;
    }
    case "domains": {
      if (!params.entityKey.startsWith("infra.domain.")) {
        errors.push({ field: "entityKey", message: "도메인 ID는 'infra.domain.<slug>' 형식이어야 합니다." });
      }
      if (typeof attrs.domain !== "string" || attrs.domain.trim().length === 0) {
        errors.push({ field: "attributes.domain", message: "도메인 호스트명이 필요합니다." });
      }
      if (typeof attrs.provider !== "string" || attrs.provider.trim().length === 0) {
        errors.push({ field: "attributes.provider", message: "DNS 제공자(provider)가 필요합니다." });
      }
      break;
    }
    case "accounts": {
      const hasEmail = typeof attrs.email === "string" && attrs.email.trim().length > 0;
      const hasOrg = typeof attrs.org === "string" && attrs.org.trim().length > 0;
      if (!hasEmail && !hasOrg) {
        errors.push({ field: "attributes", message: "계정 항목은 email 또는 org 중 하나 이상이 필요합니다." });
      }
      break;
    }
    case "secrets": {
      if (typeof attrs.env !== "string" || !ENV_VAR_REGEX.test(attrs.env)) {
        errors.push({ field: "attributes.env", message: "환경변수 이름(예: GITHUB_TOKEN) 형식이어야 합니다." });
      }
      if (
        !Array.isArray(attrs.stored_in) ||
        attrs.stored_in.length === 0 ||
        !attrs.stored_in.every((v) => typeof v === "string" && v.trim().length > 0)
      ) {
        errors.push({ field: "attributes.stored_in", message: "시크릿 보관 금고 위치 목록(stored_in)이 필요합니다." });
      }
      break;
    }
    case "products": {
      if (typeof attrs.name !== "string" || attrs.name.trim().length === 0) {
        errors.push({ field: "attributes.name", message: "제품 이름(name)이 필요합니다." });
      }
      if (typeof attrs.repo !== "string" || !REPO_SLUG_REGEX.test(attrs.repo)) {
        errors.push({ field: "attributes.repo", message: "저장소 슬러그(owner/repo) 형식이 필요합니다." });
      }
      if (!["public", "private", "internal"].includes(String(attrs.visibility))) {
        errors.push({ field: "attributes.visibility", message: "public | private | internal 중 하나여야 합니다." });
      }
      break;
    }
    case "policies": {
      if (typeof attrs.title !== "string" || attrs.title.trim().length === 0) {
        errors.push({ field: "attributes.title", message: "정책 제목(title)이 필요합니다." });
      }
      if (typeof attrs.rule !== "string" || attrs.rule.trim().length === 0) {
        errors.push({ field: "attributes.rule", message: "정책 규칙 본문(rule)이 필요합니다." });
      }
      break;
    }
    case "roles": {
      if (typeof attrs.name !== "string" || attrs.name.trim().length === 0) {
        errors.push({ field: "attributes.name", message: "역할 이름(name)이 필요합니다." });
      }
      if (attrs.approves !== undefined && !Array.isArray(attrs.approves)) {
        errors.push({ field: "attributes.approves", message: "승인 권한 목록(approves)은 배열이어야 합니다." });
      }
      break;
    }
    case "glossary": {
      if (typeof attrs.term !== "string" || attrs.term.trim().length === 0) {
        errors.push({ field: "attributes.term", message: "용어(term)가 필요합니다." });
      }
      if (typeof attrs.meaning !== "string" || attrs.meaning.trim().length === 0) {
        errors.push({ field: "attributes.meaning", message: "용어 정의(meaning)가 필요합니다." });
      }
      break;
    }
    case "hr": {
      break;
    }
    default: {
      // 동적 TBox 유형의 필수 필드 검증
      if (params.entityTypeMeta) {
        for (const field of params.entityTypeMeta.requiredFields) {
          const val = attrs[field];
          const isEmpty =
            val === undefined ||
            val === null ||
            (typeof val === "string" && val.trim().length === 0) ||
            (Array.isArray(val) && val.length === 0);
          if (isEmpty) {
            errors.push({
              field: `attributes.${field}`,
              message: `'${params.domainGroup}' 유형의 필수 속성 '${field}' 값이 필요합니다.`,
            });
          }
        }
      }
      break;
    }
  }

  if (errors.length > 0) {
    throw new DomainRuleViolation("지식베이스 도메인 스키마 검증에 실패했습니다.", errors);
  }
}

export function deriveTitleAndSummary(
  entityKey: string,
  domainGroup: OntologyDomainGroup,
  attributes: Record<string, unknown>,
  explicitTitle?: string,
  explicitSummary?: string,
): { title: string; summary: string } {
  let title = explicitTitle?.trim() || "";
  if (!title) {
    if (domainGroup === "hosts") title = String(attributes.hostname ?? attributes.name ?? entityKey);
    else if (domainGroup === "services") title = String(attributes.name ?? entityKey);
    else if (domainGroup === "domains") title = String(attributes.domain ?? entityKey);
    else if (domainGroup === "accounts")
      title = String(attributes.email ?? attributes.org ?? entityKey);
    else if (domainGroup === "secrets") title = String(attributes.env ?? entityKey);
    else if (domainGroup === "products") title = String(attributes.name ?? entityKey);
    else if (domainGroup === "policies") title = String(attributes.title ?? entityKey);
    else if (domainGroup === "roles") title = String(attributes.name ?? entityKey);
    else if (domainGroup === "glossary") title = String(attributes.term ?? entityKey);
    else title = String(attributes.title ?? attributes.name ?? attributes.term ?? entityKey);
  }

  let summary = explicitSummary?.trim() || "";
  if (!summary) {
    const candidate =
      attributes.rule ??
      attributes.meaning ??
      attributes.purpose ??
      attributes.scope ??
      attributes.note ??
      attributes.repo ??
      attributes.runtime ??
      attributes.provider ??
      "";
    summary = String(candidate).trim().slice(0, 300);
  }

  return { title, summary };
}

export function extractRelationsFromAttributes(
  domainGroup: OntologyDomainGroup,
  attributes: Record<string, unknown>,
  allowedRelationTypes?: ReadonlySet<string>,
): ExtractedRelation[] {
  const relations: ExtractedRelation[] = [];
  const seen = new Set<string>();

  const push = (toEntityKey: unknown, relationType: string, sourceField: string) => {
    if (typeof toEntityKey !== "string" || !LAYER1_KEY_REGEX.test(toEntityKey)) return;
    if (allowedRelationTypes && allowedRelationTypes.size > 0 && !allowedRelationTypes.has(relationType)) {
      return;
    }
    const dedupe = `${toEntityKey}|${relationType}|${sourceField}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    relations.push({ toEntityKey, relationType, sourceField });
  };

  if (domainGroup === "products") {
    const hosting = attributes.hosting as Record<string, unknown> | undefined;
    if (hosting && typeof hosting === "object") {
      push(hosting.dns, "hosting_dns", "hosting.dns");
    }
    push(attributes.owner, "owned_by", "owner");
    if (Array.isArray(attributes.policies)) {
      for (const policyId of attributes.policies) {
        push(policyId, "governed_by_policy", "policies");
      }
    }
    if (Array.isArray(attributes.secrets)) {
      for (const secretId of attributes.secrets) {
        push(secretId, "authenticates_with", "secrets");
      }
    }
    push(attributes.host, "hosted_on", "host");
    if (Array.isArray(attributes.depends_on)) {
      for (const target of attributes.depends_on) {
        push(target, "depends_on", "depends_on");
      }
    }
  }

  if (domainGroup === "services") {
    push(attributes.host, "hosted_on", "host");
    push(attributes.owner, "owned_by", "owner");
    push(attributes.dns ?? attributes.domain, "exposes_domain", "dns");
    if (Array.isArray(attributes.secrets)) {
      for (const secretId of attributes.secrets) {
        push(secretId, "authenticates_with", "secrets");
      }
    }
    if (Array.isArray(attributes.policies)) {
      for (const policyId of attributes.policies) {
        push(policyId, "governed_by_policy", "policies");
      }
    }
    if (Array.isArray(attributes.depends_on)) {
      for (const target of attributes.depends_on) {
        push(target, "depends_on", "depends_on");
      }
    }
  }

  if (domainGroup === "roles") {
    push(attributes.email_ref, "email_ref", "email_ref");
  }

  if (Array.isArray(attributes.refs)) {
    for (const refId of attributes.refs) {
      push(refId, "references", "refs");
    }
  }

  // 1급 명시 관계 배열: attributes.relations = [{ relationType, toEntityKey }]
  if (Array.isArray(attributes.relations)) {
    for (const item of attributes.relations) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.relationType !== "string" || !RELATION_TYPE_REGEX.test(entry.relationType)) {
        continue;
      }
      if (
        allowedRelationTypes &&
        allowedRelationTypes.size > 0 &&
        !allowedRelationTypes.has(entry.relationType)
      ) {
        throw new DomainRuleViolation(
          `등록되지 않은 관계 유형입니다: '${entry.relationType}'`,
          [
            {
              field: "attributes.relations",
              message: "유형 · 규칙 탭의 관계 사전에 등록된 관계 키를 사용하세요.",
            },
          ],
        );
      }
      push(entry.toEntityKey, entry.relationType, "relations");
    }
  }

  return relations;
}

export function buildSearchText(
  entityKey: string,
  title: string,
  summary: string,
  attributes: Record<string, unknown>,
): string {
  const parts: string[] = [entityKey, title, summary];
  const collect = (val: unknown) => {
    if (typeof val === "string") {
      parts.push(val);
    } else if (Array.isArray(val)) {
      for (const item of val) collect(item);
    } else if (val && typeof val === "object") {
      for (const v of Object.values(val as Record<string, unknown>)) collect(v);
    }
  };
  collect(attributes);
  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 4000);
}

export function isValidStatus(value: string): value is OntologyStatus {
  return value === "verified" || value === "inferred" || value === "needs-review";
}
