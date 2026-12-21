import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { Team } from "./team";

/**
 * 팀 계층 트리의 순환 참조를 방지하고 들여쓰기 정렬 순서를 계산하는 순수 도메인 정책입니다.
 */
export class TeamHierarchyPolicy {
  static assertNoCycle(
    activeTeams: ReadonlyArray<Pick<Team, "id" | "parentId">>,
    targetTeamId: string,
    nextParentId: string | null,
  ): void {
    if (!nextParentId) return;
    if (nextParentId === targetTeamId) {
      throw new DomainRuleViolation("팀의 상위 팀으로 자기 자신을 지정할 수 없습니다.");
    }
    const parentById = new Map<string, string | null>();
    for (const team of activeTeams) {
      parentById.set(team.id, team.parentId);
    }
    const visited = new Set<string>([targetTeamId]);
    let cursor: string | null | undefined = nextParentId;
    while (cursor) {
      if (visited.has(cursor)) {
        throw new DomainRuleViolation(
          "하위 팀을 상위 팀으로 지정하여 순환 구조를 만들 수 없습니다.",
        );
      }
      visited.add(cursor);
      cursor = parentById.get(cursor);
    }
  }

  static flattenWithDepth<T extends Pick<Team, "id" | "parentId" | "position" | "name">>(
    teams: ReadonlyArray<T>,
  ): Array<{ team: T; depth: number }> {
    const byId = new Set(teams.map((t) => t.id));
    const childrenByParent = new Map<string | null, T[]>();
    for (const team of teams) {
      const parentKey = team.parentId && byId.has(team.parentId) ? team.parentId : null;
      const list = childrenByParent.get(parentKey) ?? [];
      list.push(team);
      childrenByParent.set(parentKey, list);
    }
    for (const list of childrenByParent.values()) {
      list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "ko"));
    }

    const output: Array<{ team: T; depth: number }> = [];
    const visited = new Set<string>();
    const visit = (parentId: string | null, depth: number) => {
      const children = childrenByParent.get(parentId) ?? [];
      for (const child of children) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        output.push({ team: child, depth });
        visit(child.id, depth + 1);
      }
    };
    visit(null, 0);
    return output;
  }
}
