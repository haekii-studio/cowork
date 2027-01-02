import type { CatalogRuntime } from "../../catalog.facade";
import { parseSkillMarkdown } from "./skill-governance.policy";

/**
 * ADR-0020 역량 기반 스킬 게이팅 정책입니다.
 * 스킬의 실행 자격을 영문 소문자 역량 토큰(requires)으로 정규화·파싱하고
 * 에이전트 보유 역량과 비교해 선로드 및 실행 가능 여부를 판정합니다.
 */
export class SkillEligibilityPolicy {
  private static readonly NON_ASCII_OR_HANGUL_REGEX = /[^\x21-\x7E]/;
  private static readonly VALID_TOKEN_REGEX =
    /^(?:none|filesystem|shell|git|browser|(?:bin|mcp|env):[a-z0-9][a-z0-9._-]*)$/;
  private static readonly SLUG_DEFAULT_REQUIRES: Readonly<Record<string, readonly string[]>> = {
    "erd-to-ddd": ["none"],
    "lean-sdlc": ["none"],
    "agent-context": ["none"],
    feedback: ["none"],
    "haekii-ui": ["none"],
    "haekii-ui-review": ["none"],
    "git-and-release": ["git"],
    "issue-management": ["git", "bin:gh"],
    "cloudflare-site-connect": ["mcp:cloudflare"],
    "server-nestjs": ["filesystem"],
    "haekii-repo-setup": ["filesystem", "git"],
    vibe: ["filesystem", "shell", "git"],
  };

  static normalizeRequires(raw: unknown): string[] {
    const candidates = SkillEligibilityPolicy.extractRawTokens(raw);
    const tokens = new Set<string>();

    for (const candidate of candidates) {
      const normalized = candidate.trim().toLowerCase();
      if (!normalized) continue;
      if (SkillEligibilityPolicy.NON_ASCII_OR_HANGUL_REGEX.test(normalized)) continue;
      if (!SkillEligibilityPolicy.VALID_TOKEN_REGEX.test(normalized)) continue;
      tokens.add(normalized);
    }

    if (tokens.size === 0) {
      return ["none"];
    }
    if (tokens.size > 1 && tokens.has("none")) {
      tokens.delete("none");
    }
    return [...tokens].sort();
  }

  static parseRequiresFromFrontmatter(
    contentBody: string | null | undefined,
    fallbackRuntime?: CatalogRuntime,
    slug?: string,
  ): string[] {
    const explicit = SkillEligibilityPolicy.extractExplicitRequiresFromMarkdown(contentBody);
    if (explicit.found) {
      return SkillEligibilityPolicy.normalizeRequires(explicit.value);
    }

    const normalizedSlug = (slug ?? "").trim().toLowerCase();
    if (normalizedSlug && normalizedSlug in SkillEligibilityPolicy.SLUG_DEFAULT_REQUIRES) {
      return SkillEligibilityPolicy.normalizeRequires(
        SkillEligibilityPolicy.SLUG_DEFAULT_REQUIRES[normalizedSlug],
      );
    }

    if (fallbackRuntime === "workspace") {
      return ["filesystem", "shell"];
    }
    return ["none"];
  }

  static buildAgentCapabilities(params?: {
    equippedMcpRefs?: ReadonlyArray<string>;
    targetPluginMcpRefs?: ReadonlyArray<string>;
    baseCapabilities?: ReadonlyArray<string>;
  }): string[] {
    const caps = new Set<string>(["fellow-core"]);

    for (const base of params?.baseCapabilities ?? []) {
      const normalized = base.trim().toLowerCase();
      if (normalized && !SkillEligibilityPolicy.NON_ASCII_OR_HANGUL_REGEX.test(normalized)) {
        caps.add(normalized);
      }
    }

    const mcpRefs = [
      ...(params?.equippedMcpRefs ?? []),
      ...(params?.targetPluginMcpRefs ?? []),
    ];
    for (const ref of mcpRefs) {
      const raw = ref.trim().toLowerCase();
      if (!raw) continue;
      const prefixed = raw.startsWith("mcp:") ? raw : `mcp:${raw}`;
      if (SkillEligibilityPolicy.NON_ASCII_OR_HANGUL_REGEX.test(prefixed)) continue;
      if (SkillEligibilityPolicy.VALID_TOKEN_REGEX.test(prefixed)) {
        caps.add(prefixed);
      }
    }

    return [...caps].sort();
  }

  static evaluateSkillEligibility(
    requires: ReadonlyArray<string> | null | undefined,
    agentCaps: ReadonlyArray<string>,
  ): SkillEligibilityResult {
    const normalizedRequires = SkillEligibilityPolicy.normalizeRequires(requires);
    if (normalizedRequires.length === 1 && normalizedRequires[0] === "none") {
      return { eligible: true, missing: [] };
    }

    const capSet = new Set(agentCaps.map((cap) => cap.trim().toLowerCase()).filter(Boolean));
    const missing = normalizedRequires.filter((req) => req !== "none" && !capSet.has(req));
    return {
      eligible: missing.length === 0,
      missing,
    };
  }

  static evaluatePluginForAgent<T extends SkillEligibilityInput>(
    skills: ReadonlyArray<T>,
    agentCaps: ReadonlyArray<string>,
  ): PluginAgentEligibilityResult<T> {
    const eligibleSkills: T[] = [];
    const ineligibleSkills: IneligibleSkillDetail[] = [];

    for (const skill of skills) {
      const requires =
        skill.requires && skill.requires.length > 0
          ? SkillEligibilityPolicy.normalizeRequires(skill.requires)
          : SkillEligibilityPolicy.parseRequiresFromFrontmatter(
              undefined,
              skill.runtime,
              skill.slug,
            );
      const evaluation = SkillEligibilityPolicy.evaluateSkillEligibility(requires, agentCaps);
      if (evaluation.eligible) {
        eligibleSkills.push(skill);
      } else {
        ineligibleSkills.push({
          slug: skill.slug,
          title: skill.title,
          requires,
          missing: evaluation.missing,
        });
      }
    }

    return {
      eligibleSkillCount: eligibleSkills.length,
      totalSkillCount: skills.length,
      eligibleSkills,
      ineligibleSkills,
    };
  }

  private static extractExplicitRequiresFromMarkdown(
    contentBody: string | null | undefined,
  ): { found: boolean; value: unknown } {
    if (!contentBody || !contentBody.trim()) {
      return { found: false, value: undefined };
    }

    let frontmatter: Record<string, unknown>;
    try {
      const parsed = parseSkillMarkdown(contentBody);
      if (!parsed.hasFrontmatter) {
        return { found: false, value: undefined };
      }
      frontmatter = parsed.frontmatter;
    } catch {
      // 잘못된 YAML 프런트매터가 읽기 폴백이나 목록 조회를 중단시키지 않도록 기본값으로 폴백합니다.
      return { found: false, value: undefined };
    }

    const metadata = SkillEligibilityPolicy.asRecord(frontmatter.metadata);
    const fellowMeta = SkillEligibilityPolicy.asRecord(metadata?.fellow);
    if (fellowMeta && Object.prototype.hasOwnProperty.call(fellowMeta, "requires")) {
      return { found: true, value: fellowMeta.requires };
    }
    const coworkMeta = SkillEligibilityPolicy.asRecord(metadata?.cowork);
    if (coworkMeta && Object.prototype.hasOwnProperty.call(coworkMeta, "requires")) {
      return { found: true, value: coworkMeta.requires };
    }
    if (Object.prototype.hasOwnProperty.call(frontmatter, "requires")) {
      return { found: true, value: frontmatter.requires };
    }
    const openclawMeta = SkillEligibilityPolicy.asRecord(metadata?.openclaw);
    if (openclawMeta && Object.prototype.hasOwnProperty.call(openclawMeta, "requires")) {
      return { found: true, value: openclawMeta.requires };
    }

    return { found: false, value: undefined };
  }

  private static extractRawTokens(raw: unknown): string[] {
    if (raw === null || raw === undefined) return [];
    if (typeof raw === "string") {
      return raw
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
    }
    if (Array.isArray(raw)) {
      const out: string[] = [];
      for (const entry of raw) {
        if (typeof entry === "string") out.push(entry);
      }
      return out;
    }
    const record = SkillEligibilityPolicy.asRecord(raw);
    if (!record) return [];

    const out: string[] = [];
    const pushPrefixed = (value: unknown, prefix: string) => {
      if (!Array.isArray(value)) return;
      for (const item of value) {
        if (typeof item === "string" && item.trim()) {
          const trimmed = item.trim().toLowerCase();
          out.push(trimmed.startsWith(`${prefix}:`) ? trimmed : `${prefix}:${trimmed}`);
        }
      }
    };
    const pushPlain = (value: unknown) => {
      if (!Array.isArray(value)) return;
      for (const item of value) {
        if (typeof item === "string" && item.trim()) {
          out.push(item.trim());
        }
      }
    };

    pushPlain(record.capabilities);
    pushPlain(record.caps);
    pushPrefixed(record.bins, "bin");
    pushPrefixed(record.env, "env");
    pushPrefixed(record.mcp, "mcp");
    return out;
  }

  private static asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  }
}

export interface SkillEligibilityInput {
  slug: string;
  title: string;
  requires?: ReadonlyArray<string>;
  runtime?: CatalogRuntime;
}

export interface SkillEligibilityResult {
  eligible: boolean;
  missing: string[];
}

export interface IneligibleSkillDetail {
  slug: string;
  title: string;
  requires: string[];
  missing: string[];
}

export interface PluginAgentEligibilityResult<T extends SkillEligibilityInput = SkillEligibilityInput> {
  eligibleSkillCount: number;
  totalSkillCount: number;
  eligibleSkills: T[];
  ineligibleSkills: IneligibleSkillDetail[];
}
