import { useMemo, useState } from "react";
import { Badge, Button, Callout, Skeleton } from "@haekii-studio/ui-react";
import type {
  AgentContextBudgetView,
  AgentCoreConnections,
  ContextBudgetItemView,
  ContextBudgetStatus,
} from "@/shared/api/types";

export interface AgentContextBudgetCardProps {
  readonly budget: AgentContextBudgetView | undefined;
  readonly loading?: boolean;
  readonly coreConnections: AgentCoreConnections;
  readonly disabledEquipmentKeys: readonly string[];
}

function formatNumber(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString("en-US");
}

function resolveBudgetStatus(percent: number): ContextBudgetStatus {
  if (percent > 100) return "overflow";
  if (percent >= 75) return "warning";
  return "ok";
}

function mergeWorstStatus(a: ContextBudgetStatus, b: ContextBudgetStatus): ContextBudgetStatus {
  if (a === "overflow" || b === "overflow") return "overflow";
  if (a === "warning" || b === "warning") return "warning";
  return "ok";
}

function statusMeta(status: ContextBudgetStatus): {
  label: string;
  badgeColor: "success" | "warning" | "danger";
  dotClass: string;
  textClass: string;
} {
  if (status === "overflow") {
    return {
      label: "초과",
      badgeColor: "danger",
      dotClass: "bg-danger",
      textClass: "text-danger-on-quiet font-medium",
    };
  }
  if (status === "warning") {
    return {
      label: "주의",
      badgeColor: "warning",
      dotClass: "bg-warning",
      textClass: "text-warning-on-quiet font-medium",
    };
  }
  return {
    label: "정상",
    badgeColor: "success",
    dotClass: "bg-success",
    textClass: "text-normal",
  };
}

/**
 * 4-I2B. 에이전트 상세 · 연결 탭의 2트랙 동적 컨텍스트 예산 게이지 카드입니다.
 * 저장 전 토글 상태(기본 연결·플러그인 활성 여부)에 따라 즉시 수치를 재계산합니다.
 */
export function AgentContextBudgetCard({
  budget,
  loading,
  coreConnections,
  disabledEquipmentKeys,
}: AgentContextBudgetCardProps) {
  const [expanded, setExpanded] = useState<{
    instructions: boolean;
    skills: boolean;
    mcpTools: boolean;
  }>({
    instructions: false,
    skills: false,
    mcpTools: false,
  });

  const live = useMemo(() => {
    if (!budget) return null;

    const disabledSet = new Set(disabledEquipmentKeys);
    const activePluginSlugs = new Set<string>();
    const inactivePluginSlugs = new Set<string>();
    for (const plugin of budget.connectedPlugins) {
      if (disabledSet.has(plugin.canonicalKey)) {
        inactivePluginSlugs.add(plugin.slug);
      } else {
        activePluginSlugs.add(plugin.slug);
      }
    }

    const isInstructionActive = (item: ContextBudgetItemView) => {
      if (item.id === "knowledge" || item.id === "pinned-knowledge" || item.label.includes("지식")) {
        return coreConnections.knowledge;
      }
      if (item.id === "memory" || item.label.includes("장기 기억")) {
        return coreConnections.memory;
      }
      return item.enabled;
    };

    const isPluginItemActive = (item: ContextBudgetItemView) => {
      if (item.pluginSlug) {
        if (inactivePluginSlugs.has(item.pluginSlug)) return false;
        if (activePluginSlugs.has(item.pluginSlug)) return true;
      }
      return item.enabled;
    };

    const instructionItems = budget.groups.instructions.items.map((item) => ({
      ...item,
      active: isInstructionActive(item),
    }));
    const skillItems = budget.groups.skills.items.map((item) => ({
      ...item,
      active: isPluginItemActive(item),
    }));
    const mcpItems = budget.groups.mcpTools.items.map((item) => ({
      ...item,
      active: isPluginItemActive(item),
    }));

    const track1Used = instructionItems.reduce((sum, i) => sum + (i.active ? i.tokens : 0), 0);
    const skillsUsed = skillItems.reduce((sum, i) => sum + (i.active ? i.tokens : 0), 0);
    const mcpUsed = mcpItems.reduce((sum, i) => sum + (i.active ? i.tokens : 0), 0);
    const track2Used = skillsUsed + mcpUsed;

    const track1Budget = Math.max(1, budget.track1.budgetTokens);
    const track2Budget = Math.max(1, budget.track2.budgetTokens);

    const track1Pct = (track1Used / track1Budget) * 100;
    const track2Pct = (track2Used / track2Budget) * 100;
    const skillsPct = (skillsUsed / track2Budget) * 100;
    const mcpPct = (mcpUsed / track2Budget) * 100;

    const track1Status = resolveBudgetStatus(track1Pct);
    const track2Status = resolveBudgetStatus(track2Pct);
    const overallStatus = mergeWorstStatus(track1Status, track2Status);

    const mcpToolSearchActive = mcpUsed > budget.mcpToolSearchThreshold || track2Pct > 100;
    const effectiveSkillsPct = mcpToolSearchActive ? skillsPct : track2Pct;
    const skillTruncationActive =
      budget.skillDescriptionTruncationActive && track2Pct > 100 && effectiveSkillsPct > 100;

    return {
      instructionItems,
      skillItems,
      mcpItems,
      activeSkillCount: skillItems.filter((i) => i.active).length,
      activeMcpToolCount: mcpItems.reduce(
        (sum, i) => sum + (i.active ? (i.toolCount ?? 0) : 0),
        0,
      ),
      track1Used,
      track1Budget,
      track1Pct,
      track1Status,
      skillsUsed,
      skillsPct,
      mcpUsed,
      mcpPct,
      track2Used,
      track2Budget,
      track2Pct,
      track2Status,
      overallStatus,
      mcpToolSearchActive,
      skillTruncationActive: skillTruncationActive || skillsUsed > track2Budget,
    };
  }, [budget, coreConnections, disabledEquipmentKeys]);

  if (loading && !budget) {
    return (
      <section aria-label="기본 시작 컨텍스트" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-4">
          <Skeleton shape="text" width="180px" height="16px" />
          <Skeleton shape="rect" width="48px" height="20px" />
        </div>
        <Skeleton shape="rect" width="100%" height="8px" />
        <Skeleton shape="rect" width="100%" height="8px" />
      </section>
    );
  }

  if (!budget || !live) {
    return null;
  }

  const badge = statusMeta(live.overallStatus);
  const track2Style = statusMeta(live.track2Status);
  const track1Style = statusMeta(live.track1Status);

  const toggleGroup = (key: "instructions" | "skills" | "mcpTools") => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section aria-label="기본 시작 컨텍스트" className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet m-0">
            기본 시작 컨텍스트
          </h2>
          <Badge color="neutral" variant="filled" size="xs" shape="rounded" className="font-mono">
            {budget.modelLabel} · {budget.contextWindowLabel} 기준
          </Badge>
        </div>

        <Badge color={badge.badgeColor} variant="filled-outlined" size="xs" shape="rounded">
          <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} aria-hidden="true" />
          <span>{badge.label}</span>
        </Badge>
      </div>

      <p className="text-[12px] leading-[1.45] text-quiet m-0 break-keep">
        선택 모델의 컨텍스트 창에 맞춰 예산이 자동 계산돼요. MCP 도구가 10%를 넘거나 예산을
        초과하면 온디맨드 검색(Tool Search) 전환 및 긴 스킬 설명부터 자동 축약돼요. 스킬
        본문(SKILL.md)은 온디맨드 로딩이라 여기에 포함되지 않아요.
      </p>

      {/* 2트랙 예산 게이지 */}
      <div className="flex flex-col gap-2.5 pt-0.5">
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-4 text-[12px] leading-4">
            <span className="font-medium text-normal">상시 지침 &amp; 지식</span>
            <span className={`font-mono tabular-nums ${track1Style.textClass}`}>
              {formatNumber(live.track1Used)} / {formatNumber(live.track1Budget)} 토큰 (
              {live.track1Pct.toFixed(1)}%)
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-surface-lowered overflow-hidden">
            <div
              className="h-full rounded-full bg-info transition-all duration-150 ease-out"
              style={{ width: `${Math.min(100, live.track1Pct)}%` }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-4 text-[12px] leading-4">
            <span className="font-medium text-normal">플러그인 선로드 (스킬 · MCP)</span>
            <span className={`font-mono tabular-nums ${track2Style.textClass}`}>
              {formatNumber(live.track2Used)} / {formatNumber(live.track2Budget)} 토큰 (
              {live.track2Pct.toFixed(1)}%)
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-surface-lowered overflow-hidden flex">
            <div
              className="h-full bg-success transition-all duration-150 ease-out"
              style={{ width: `${Math.min(100, live.skillsPct)}%` }}
            />
            <div
              className="h-full bg-brand transition-all duration-150 ease-out"
              style={{
                width: `${Math.min(
                  Math.max(0, 100 - Math.min(100, live.skillsPct)),
                  live.mcpPct,
                )}%`,
              }}
            />
          </div>
        </div>
      </div>

      {live.mcpToolSearchActive || live.skillTruncationActive ? (
        <Callout color={live.overallStatus === "overflow" ? "danger" : "warning"} size="s">
          <p className="m-0 text-[12px] leading-[1.45]">
            {live.mcpToolSearchActive
              ? "원격 MCP 도구 비중이 높아 실행 시 Tool Search 지연 로딩 모드로 자동 전환돼요."
              : null}
            {live.mcpToolSearchActive && live.skillTruncationActive ? " " : null}
            {live.skillTruncationActive
              ? "트랙 2 예산 초과로 가장 긴 스킬 설명부터 결정론적으로 축약돼요."
              : null}
          </p>
        </Callout>
      ) : null}

      {/* 3개 그룹별 접기/펼치기 (기본값: 모두 접힘) */}
      <div className="border-t border-surface flex flex-col divide-y divide-surface/70">
        {/* 그룹 1: 지침 & 지식 */}
        <div className="py-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] leading-4 font-medium text-normal min-w-0">
              <span className="w-2 h-2 rounded-full bg-info shrink-0" aria-hidden="true" />
              <span className="tabular-nums truncate">
                지침 &amp; 지식 ({formatNumber(live.track1Used)} 토큰 ·{" "}
                {live.track1Pct.toFixed(1)}%)
              </span>
            </span>
            <Button
              variant="plain"
              size="xs"
              aria-expanded={expanded.instructions}
              className="text-quiet hover:text-normal shrink-0 !px-1.5"
              onClick={() => toggleGroup("instructions")}
            >
              {expanded.instructions
                ? "세부 내역 숨기기"
                : `세부 내역 ${live.instructionItems.length}건 표시`}
            </Button>
          </div>

          {expanded.instructions ? (
            <div className="pl-3.5 flex flex-col gap-1.5 pt-0.5">
              {live.instructionItems.length === 0 ? (
                <span className="text-[12px] text-quiet">포함된 항목이 없어요.</span>
              ) : (
                live.instructionItems.map((item) => (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-3 text-[12px] leading-4 ${
                      item.active ? "text-normal" : "text-quiet opacity-55 line-through"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium shrink-0">{item.label}</span>
                      {item.description ? (
                        <span className="text-quiet truncate">{item.description}</span>
                      ) : null}
                    </div>
                    <span className="font-mono text-quiet tabular-nums shrink-0">
                      {formatNumber(item.active ? item.tokens : 0)}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>

        {/* 그룹 2: 스킬 목록 */}
        <div className="py-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] leading-4 font-medium text-normal min-w-0">
              <span className="w-2 h-2 rounded-full bg-success shrink-0" aria-hidden="true" />
              <span className="tabular-nums truncate">
                스킬 목록 ({formatNumber(live.skillsUsed)} 토큰 · {live.skillsPct.toFixed(1)}%)
              </span>
            </span>
            <Button
              variant="plain"
              size="xs"
              aria-expanded={expanded.skills}
              className="text-quiet hover:text-normal shrink-0 !px-1.5"
              onClick={() => toggleGroup("skills")}
            >
              {expanded.skills
                ? "세부 내역 숨기기"
                : `세부 내역 ${live.activeSkillCount}개 표시`}
            </Button>
          </div>

          {expanded.skills ? (
            <div className="pl-3.5 flex flex-col gap-1.5 pt-0.5">
              {live.skillItems.length === 0 ? (
                <span className="text-[12px] text-quiet">연결된 스킬이 없어요.</span>
              ) : (
                live.skillItems.map((item) => (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-3 text-[12px] leading-4 min-w-0 ${
                      item.active ? "text-normal" : "text-quiet opacity-55 line-through"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span className="font-mono text-normal shrink-0">
                        {item.skillSlug ?? item.label}
                      </span>
                      {item.pluginTitle ? (
                        <Badge
                          color="neutral"
                          variant="filled"
                          size="xs"
                          shape="rounded"
                          className="shrink-0"
                        >
                          플러그인: {item.pluginTitle}
                        </Badge>
                      ) : null}
                      {item.description ? (
                        <span className="text-quiet truncate">{item.description}</span>
                      ) : null}
                    </div>
                    <span className="font-mono text-quiet tabular-nums shrink-0">
                      {formatNumber(item.active ? item.tokens : 0)}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>

        {/* 그룹 3: MCP 도구 */}
        <div className="py-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] leading-4 font-medium text-normal min-w-0">
              <span className="w-2 h-2 rounded-full bg-brand shrink-0" aria-hidden="true" />
              <span className="tabular-nums truncate">
                MCP 도구 ({formatNumber(live.mcpUsed)} 토큰 · {live.mcpPct.toFixed(1)}%)
              </span>
            </span>
            <Button
              variant="plain"
              size="xs"
              aria-expanded={expanded.mcpTools}
              className="text-quiet hover:text-normal shrink-0 !px-1.5"
              onClick={() => toggleGroup("mcpTools")}
            >
              {expanded.mcpTools
                ? "세부 내역 숨기기"
                : live.activeMcpToolCount > 0
                  ? `세부 내역 ${live.activeMcpToolCount}개 표시`
                  : `세부 내역 ${live.mcpItems.length}건 표시`}
            </Button>
          </div>

          {expanded.mcpTools ? (
            <div className="pl-3.5 flex flex-col gap-1.5 pt-0.5">
              {live.mcpItems.length === 0 ? (
                <span className="text-[12px] text-quiet">연결된 MCP 도구 서버가 없어요.</span>
              ) : (
                live.mcpItems.map((item) => (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-3 text-[12px] leading-4 min-w-0 ${
                      item.active ? "text-normal" : "text-quiet opacity-55 line-through"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="font-medium text-normal truncate">
                        {item.pluginTitle ?? item.label}
                      </span>
                      {typeof item.toolCount === "number" ? (
                        <span className="text-quiet tabular-nums shrink-0">
                          도구 {item.toolCount}개
                        </span>
                      ) : null}
                      {item.description ? (
                        <span className="text-quiet truncate">{item.description}</span>
                      ) : null}
                    </div>
                    <span className="font-mono text-quiet tabular-nums shrink-0">
                      {formatNumber(item.active ? item.tokens : 0)}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
