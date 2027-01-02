import type {
  PluginAgentBindingView,
  PluginIneligibleSkill,
  PluginSkillSummary,
} from "@/shared/api/types";

export const LOCAL_CODING_AGENT_CAPS: readonly string[] = [
  "filesystem",
  "shell",
  "git",
  "bin:gh",
  "fellow-core",
  "fellow-mcp",
];

export const DEFAULT_WEB_AGENT_CAPS: readonly string[] = ["fellow-core"];

export interface SkillEligibilityResult {
  readonly eligible: boolean;
  readonly requires: string[];
  readonly missing: string[];
  readonly isFree: boolean;
}

export interface SkillRequiresSummary {
  readonly total: number;
  readonly noneCount: number;
  readonly toolCount: number;
}

export interface ResolvedAgentSkillRow {
  readonly slug: string;
  readonly title: string;
  readonly requires: string[];
  readonly eligible: boolean;
  readonly isFree: boolean;
  readonly missing: string[];
}

export interface ResolvedAgentEligibility {
  readonly totalSkillCount: number;
  readonly eligibleSkillCount: number;
  readonly ineligibleSkills: PluginIneligibleSkill[];
  readonly missingUnion: string[];
  readonly rows: ResolvedAgentSkillRow[];
}

export interface SkillRequiresSource {
  readonly requires?: readonly string[] | null;
  readonly runtime?: string | null;
}

/**
 * 스킬의 requires 영문 토큰 배열을 정규화합니다.
 * 서버가 내려준 requires를 우선 사용하고, 미수신 시 runtime으로 하위 호환 폴백합니다.
 */
export function normalizeSkillRequires(skill: SkillRequiresSource): string[] {
  const raw = Array.isArray(skill.requires) ? skill.requires : [];
  const normalized = Array.from(
    new Set(
      raw
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0),
    ),
  );

  if (normalized.length > 0) {
    const specific = normalized.filter((cap) => cap !== "none");
    return specific.length > 0 ? specific.sort() : ["none"];
  }

  if (skill.runtime === "workspace") {
    return ["filesystem", "shell"];
  }

  return ["none"];
}

/**
 * 추가 도구 역량 없이 대화 맥락만으로 실행 가능한 스킬(`requires: none`)인지 판별합니다.
 */
export function isFreeSkill(requires: readonly string[]): boolean {
  const normalized = normalizeSkillRequires({ requires });
  return normalized.length === 1 && normalized[0] === "none";
}

/**
 * 에이전트 보유 역량과 스킬의 requires 토큰을 비교해 실행 가능 여부와 부족 역량을 반환합니다.
 */
export function evaluateSkillEligibility(
  requires: readonly string[],
  agentCaps: readonly string[] = DEFAULT_WEB_AGENT_CAPS,
): SkillEligibilityResult {
  const normalizedRequires = normalizeSkillRequires({ requires });
  if (normalizedRequires.length === 1 && normalizedRequires[0] === "none") {
    return {
      eligible: true,
      requires: ["none"],
      missing: [],
      isFree: true,
    };
  }

  const capSet = new Set(agentCaps.map((cap) => cap.trim().toLowerCase()).filter(Boolean));
  const missing = normalizedRequires.filter((cap) => !capSet.has(cap));
  return {
    eligible: missing.length === 0,
    requires: normalizedRequires,
    missing,
    isFree: false,
  };
}

/**
 * 플러그인 소속 스킬 목록의 `requires: none` vs 도구 필요 개수를 집계합니다.
 */
export function summarizeSkillsRequires(
  skills: readonly SkillRequiresSource[],
): SkillRequiresSummary {
  let noneCount = 0;
  for (const skill of skills) {
    if (isFreeSkill(normalizeSkillRequires(skill))) {
      noneCount += 1;
    }
  }
  return {
    total: skills.length,
    noneCount,
    toolCount: Math.max(0, skills.length - noneCount),
  };
}

/**
 * 에이전트 연결 행의 스킬 자격 요약과 상세 테이블 행을 계산합니다.
 * 서버의 eligibleSkillCount / totalSkillCount / ineligibleSkills를 우선 사용하고,
 * 구버전 응답에는 클라이언트 역량 평가로 폴백합니다.
 */
export function resolveAgentEligibility(
  agent: Pick<
    PluginAgentBindingView,
    "agentCapabilities" | "eligibleSkillCount" | "totalSkillCount" | "ineligibleSkills"
  >,
  skills: readonly PluginSkillSummary[],
): ResolvedAgentEligibility {
  const agentCaps =
    Array.isArray(agent.agentCapabilities) && agent.agentCapabilities.length > 0
      ? agent.agentCapabilities
      : DEFAULT_WEB_AGENT_CAPS;

  const hasServerCounts =
    typeof agent.totalSkillCount === "number" &&
    typeof agent.eligibleSkillCount === "number";
  const hasServerIneligible = Array.isArray(agent.ineligibleSkills);

  const ineligibleMap = new Map<string, PluginIneligibleSkill>();
  if (hasServerIneligible) {
    for (const item of agent.ineligibleSkills!) {
      ineligibleMap.set(item.slug, {
        slug: item.slug,
        title: item.title,
        requires: normalizeSkillRequires({ requires: item.requires }),
        missing: item.missing,
      });
    }
  }

  const rows: ResolvedAgentSkillRow[] = skills.map((skill) => {
    const serverIneligible = ineligibleMap.get(skill.slug);
    if (serverIneligible) {
      return {
        slug: skill.slug,
        title: skill.title,
        requires: serverIneligible.requires,
        eligible: false,
        isFree: false,
        missing: serverIneligible.missing,
      };
    }

    const reqs = normalizeSkillRequires(skill);
    if (hasServerIneligible) {
      return {
        slug: skill.slug,
        title: skill.title,
        requires: reqs,
        eligible: true,
        isFree: isFreeSkill(reqs),
        missing: [],
      };
    }

    const evaluated = evaluateSkillEligibility(reqs, agentCaps);
    return {
      slug: skill.slug,
      title: skill.title,
      requires: evaluated.requires,
      eligible: evaluated.eligible,
      isFree: evaluated.isFree,
      missing: evaluated.missing,
    };
  });

  // 스킬 배열이 비어 있는데 서버가 미충족 목록만 내려준 경우를 보존합니다.
  const ineligibleSkills: PluginIneligibleSkill[] = hasServerIneligible
    ? agent.ineligibleSkills!.map((item) => ({
        slug: item.slug,
        title: item.title,
        requires: normalizeSkillRequires({ requires: item.requires }),
        missing: item.missing,
      }))
    : rows
        .filter((row) => !row.eligible)
        .map((row) => ({
          slug: row.slug,
          title: row.title,
          requires: row.requires,
          missing: row.missing,
        }));

  const sortedRows = [...rows].sort((a, b) => Number(b.eligible) - Number(a.eligible));

  const missingUnion: string[] = [];
  for (const item of ineligibleSkills) {
    for (const cap of item.missing) {
      if (!missingUnion.includes(cap)) {
        missingUnion.push(cap);
      }
    }
  }

  const totalSkillCount = hasServerCounts ? agent.totalSkillCount! : skills.length;
  const eligibleSkillCount = hasServerCounts
    ? agent.eligibleSkillCount!
    : rows.filter((row) => row.eligible).length;

  return {
    totalSkillCount,
    eligibleSkillCount,
    ineligibleSkills,
    missingUnion,
    rows: sortedRows,
  };
}
