import YAML from "yaml";
import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { OntologyDomainGroup, OntologyStatus } from "../ontology.facade";
import { isValidStatus } from "./ontology-schema.policy";

export interface ParsedYamlSeedItem {
  entityKey: string;
  domainGroup: OntologyDomainGroup;
  status: OntologyStatus;
  attributes: Record<string, unknown>;
}

interface SectionSpec {
  yamlKey: string;
  domainGroup: OntologyDomainGroup;
}

const KNOWN_SECTIONS: ReadonlyArray<SectionSpec> = [
  { yamlKey: "domains", domainGroup: "domains" },
  { yamlKey: "accounts", domainGroup: "accounts" },
  { yamlKey: "secrets", domainGroup: "secrets" },
  { yamlKey: "products", domainGroup: "products" },
  { yamlKey: "policies", domainGroup: "policies" },
  { yamlKey: "roles", domainGroup: "roles" },
  { yamlKey: "terms", domainGroup: "glossary" },
  { yamlKey: "glossary", domainGroup: "glossary" },
  { yamlKey: "hr", domainGroup: "hr" },
];

/**
 * 구 hq 저장소의 map/*.yaml 포맷을 Cowork 레이어 1 시드 엔티티 배열로 정규화합니다.
 */
export function parseHqLayer1YamlDocuments(
  files: ReadonlyArray<{ filename: string; content: string }>,
): ParsedYamlSeedItem[] {
  const items: ParsedYamlSeedItem[] = [];
  const seenKeys = new Set<string>();

  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = YAML.parse(file.content);
    } catch (err) {
      throw new DomainRuleViolation(
        `${file.filename} YAML 파싱 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (!parsed || typeof parsed !== "object") {
      continue;
    }

    const doc = parsed as Record<string, unknown>;
    for (const section of KNOWN_SECTIONS) {
      const list = doc[section.yamlKey];
      if (!Array.isArray(list)) continue;

      for (const rawItem of list) {
        if (!rawItem || typeof rawItem !== "object") continue;
        const record = { ...(rawItem as Record<string, unknown>) };
        const entityKey = typeof record.id === "string" ? record.id.trim() : "";
        if (!entityKey) {
          throw new DomainRuleViolation(
            `${file.filename} (${section.yamlKey})에 id가 없는 항목이 있습니다.`,
          );
        }
        if (seenKeys.has(entityKey)) {
          throw new DomainRuleViolation(
            `YAML 시드에 중복된 레이어 1 ID가 있습니다: '${entityKey}' (${file.filename})`,
          );
        }
        seenKeys.add(entityKey);

        const rawStatus = typeof record.status === "string" ? record.status : "needs-review";
        const status: OntologyStatus = isValidStatus(rawStatus) ? rawStatus : "needs-review";

        delete record.id;
        delete record.status;

        items.push({
          entityKey,
          domainGroup: section.domainGroup,
          status,
          attributes: record,
        });
      }
    }
  }

  return items;
}
