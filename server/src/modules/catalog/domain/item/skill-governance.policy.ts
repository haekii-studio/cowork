import crypto from "node:crypto";
import YAML from "yaml";
import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import { scanSecretsInText, scanSecretsInValue } from "../../../../shared/domain/secret-scanner";
import type { OntologyStatus } from "../../../ontology";
import type {
  CatalogAudience,
  CatalogRuntime,
  SkillAutonomy,
  SkillTier,
} from "../../catalog.facade";

export const WARN_SKILL_BODY_LINES = 350;
export const MAX_SKILL_BODY_LINES = 500;
const COLLISION_SIMILARITY_THRESHOLD = 0.55;
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LAYER1_KEY_REGEX = /^(infra|secret|product|policy|role|glossary|hr)\.[a-z0-9-]+(\.[a-z0-9-]+)*$/;
const ENV_VAR_REGEX = /^[A-Z][A-Z0-9_]+$/;

const UNSAFE_PATTERNS: ReadonlyArray<{
  severity: "error" | "warning";
  name: string;
  regex: RegExp;
}> = [
  {
    severity: "error",
    name: "프롬프트 인젝션 의심 문구",
    regex: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  },
  {
    severity: "warning",
    name: "검증 없는 원격 스크립트 파이프 실행(curl | sh)",
    regex: /\bcurl\b[^|\n]*\|\s*(?:ba)?sh\b/i,
  },
];

export interface ParsedSkillMarkdown {
  hasFrontmatter: boolean;
  frontmatter: Record<string, unknown>;
  body: string;
  bodyLines: number;
}

export interface SkillLintReport {
  errors: string[];
  warnings: string[];
}

export function sha256Hex(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

export function parseSkillMarkdown(rawContent: string): ParsedSkillMarkdown {
  const normalized = rawContent.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!match) {
    const bodyLines = normalized.length === 0 ? 0 : normalized.split("\n").length;
    return {
      hasFrontmatter: false,
      frontmatter: {},
      body: normalized,
      bodyLines,
    };
  }

  let frontmatter: Record<string, unknown> = {};
  try {
    const parsed = YAML.parse(match[1] ?? "") as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      frontmatter = parsed as Record<string, unknown>;
    }
  } catch (err) {
    throw new DomainRuleViolation(
      `SKILL.md YAML 프론트매터 파싱 실패: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const body = (match[2] ?? "").replace(/^\n+/, "");
  const bodyLines = body.length === 0 ? 0 : body.split("\n").length;

  return {
    hasFrontmatter: true,
    frontmatter,
    body,
    bodyLines,
  };
}

export function extractRelativeLinksFromMarkdown(body: string): string[] {
  const withoutCode = body.replace(/```[\s\S]*?```/g, "");
  const regex = /!?\[[^\]]*\]\(([^)]+)\)/g;
  const targets: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(withoutCode)) !== null) {
    const rawTarget = (match[1] ?? "").trim().split(/\s+/)[0] ?? "";
    if (
      !rawTarget ||
      rawTarget.startsWith("#") ||
      /^(?:https?:|mailto:|file:|data:)/i.test(rawTarget)
    ) {
      continue;
    }
    const clean = rawTarget.split("#")[0]?.split("?")[0]?.replace(/^\.\//, "") ?? "";
    if (clean) targets.push(clean);
  }
  return targets;
}

export function lintSkillContent(params: {
  slug: string;
  body: string;
  availableRelPaths: ReadonlySet<string>;
  existingDescriptions?: ReadonlyArray<{ slug: string; description: string }>;
  description: string;
}): SkillLintReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!SLUG_REGEX.test(params.slug) || params.slug.length < 2 || params.slug.length > 64) {
    errors.push(`스킬 slug '${params.slug}' 형식이 올바르지 않습니다.`);
  }

  const normalizedBody = params.body.replace(/\r\n/g, "\n");
  const lineCount = normalizedBody.length === 0 ? 0 : normalizedBody.split("\n").length;
  if (lineCount > MAX_SKILL_BODY_LINES) {
    errors.push(
      `SKILL.md 본문이 ${lineCount}줄입니다 (상한 ${MAX_SKILL_BODY_LINES}줄). 세부 내용은 하위 references/ 파일로 분리하세요.`,
    );
  } else if (lineCount > WARN_SKILL_BODY_LINES) {
    warnings.push(
      `SKILL.md 본문이 ${lineCount}줄입니다 (권장 ${WARN_SKILL_BODY_LINES}줄 이하).`,
    );
  }

  for (const finding of scanSecretsInText(normalizedBody)) {
    errors.push(`[시크릿 유출 차단] ${finding.message}`);
  }

  for (const rule of UNSAFE_PATTERNS) {
    if (rule.regex.test(normalizedBody)) {
      const msg = `[보안 패턴] ${rule.name}`;
      if (rule.severity === "error") errors.push(msg);
      else warnings.push(msg);
    }
  }

  for (const relTarget of extractRelativeLinksFromMarkdown(normalizedBody)) {
    if (!params.availableRelPaths.has(relTarget)) {
      warnings.push(`[상대 링크 확인] '${relTarget}' 첨부 파일이 아직 등록되지 않았습니다.`);
    }
  }

  if (params.existingDescriptions && params.existingDescriptions.length > 0) {
    const myTokens = tokenize(params.description);
    for (const other of params.existingDescriptions) {
      if (other.slug === params.slug) continue;
      const sim = jaccard(myTokens, tokenize(other.description));
      if (sim >= COLLISION_SIMILARITY_THRESHOLD) {
        warnings.push(
          `[트리거 충돌 의심] '${other.slug}' 스킬과 설명 유사도가 ${(sim * 100).toFixed(0)}%입니다.`,
        );
      }
    }
  }

  return { errors, warnings };
}

export interface ValidatedMcpEnvRef {
  env: string;
  secret_ref: string;
}

export function validateMcpSpec(spec: Record<string, unknown>): {
  envRefs: ValidatedMcpEnvRef[];
  layer1Refs: string[];
} {
  const secretFindings = scanSecretsInValue(spec);
  if (secretFindings.length > 0) {
    throw new DomainRuleViolation(
      "MCP 명세에 실제 시크릿 값으로 의심되는 문자열이 포함되어 저장을 차단했습니다.",
      secretFindings.map((f) => ({ field: "spec", message: f.message })),
    );
  }

  const transport = String(spec.transport ?? "");
  if (!["stdio", "http", "sse"].includes(transport)) {
    throw new DomainRuleViolation("MCP transport는 stdio | http | sse 중 하나여야 합니다.", [
      { field: "spec.transport", message: "유효한 transport를 지정하세요." },
    ]);
  }
  if (transport === "stdio" && (typeof spec.command !== "string" || !spec.command.trim())) {
    throw new DomainRuleViolation("stdio MCP에는 command가 필요합니다.", [
      { field: "spec.command", message: "실행 명령어를 입력하세요." },
    ]);
  }
  if (
    (transport === "http" || transport === "sse") &&
    (typeof spec.url !== "string" || !/^https?:\/\//i.test(spec.url))
  ) {
    throw new DomainRuleViolation("http/sse MCP에는 유효한 url이 필요합니다.", [
      { field: "spec.url", message: "http:// 또는 https:// URL을 입력하세요." },
    ]);
  }

  const envRefs: ValidatedMcpEnvRef[] = [];
  if (Array.isArray(spec.env_refs)) {
    for (const entry of spec.env_refs) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      const env = String(rec.env ?? "");
      const secretRef = String(rec.secret_ref ?? "");
      if (!ENV_VAR_REGEX.test(env) || !secretRef.startsWith("secret.")) {
        throw new DomainRuleViolation(
          "MCP env_refs는 대문자 환경변수(env)와 secret.* 참조(secret_ref) 쌍이어야 합니다.",
          [{ field: "spec.env_refs", message: `잘못된 항목: env=${env}, secret_ref=${secretRef}` }],
        );
      }
      envRefs.push({ env, secret_ref: secretRef });
    }
  }

  const layer1Refs: string[] = [];
  if (Array.isArray(spec.refs)) {
    for (const r of spec.refs) {
      if (typeof r === "string" && LAYER1_KEY_REGEX.test(r)) {
        layer1Refs.push(r);
      }
    }
  }

  return { envRefs, layer1Refs };
}

export function coerceAudience(raw: unknown): CatalogAudience {
  return raw === "dev" || raw === "ops" || raw === "docs" || raw === "all" ? raw : "all";
}

export function coerceRuntime(raw: unknown): CatalogRuntime | undefined {
  return raw === "workspace" || raw === "assistant" || raw === "universal" ? raw : undefined;
}

export function coerceAutonomy(raw: unknown): SkillAutonomy | null {
  return raw === "advisory" || raw === "draft" || raw === "execute" ? raw : null;
}

export function coerceTier(raw: unknown): SkillTier | null {
  return raw === "core" || raw === "domain" || raw === "product" ? raw : null;
}

export function coerceStatus(raw: unknown): OntologyStatus {
  return raw === "verified" || raw === "inferred" || raw === "needs-review"
    ? raw
    : "needs-review";
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9가-힣\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const token of a) {
    if (b.has(token)) inter++;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}
