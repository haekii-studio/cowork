import { Badge } from "@haekii-studio/ui-react";
import { isFreeSkill, normalizeSkillRequires } from "./skill-eligibility";

export interface SkillRequiresBadgesProps {
  readonly requires?: readonly string[] | null;
  readonly runtime?: string | null;
  readonly tone?: "default" | "missing";
}

/**
 * 스킬의 requires 영문 역량 토큰을 Haekii UI Badge로 표시합니다.
 * 도구 불필요 스킬은 항상 `requires: none`으로 표시합니다.
 */
export function SkillRequiresBadges({
  requires,
  runtime,
  tone = "default",
}: SkillRequiresBadgesProps) {
  const normalized = normalizeSkillRequires({ requires, runtime });
  if (isFreeSkill(normalized)) {
    return (
      <Badge color="success" variant="filled" size="xs" shape="rounded" className="font-mono whitespace-nowrap">
        requires: none
      </Badge>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1 min-w-0">
      {normalized.map((cap) => (
        <Badge
          key={cap}
          color={tone === "missing" ? "warning" : "info"}
          variant="filled"
          size="xs"
          shape="rounded"
          className="font-mono whitespace-nowrap"
        >
          {cap}
        </Badge>
      ))}
    </span>
  );
}
