import { useState } from "react";
import { Badge, Button, Select, Switch, Table } from "@haekii-studio/ui-react";
import type {
  PluginAgentBindingView,
  PluginPermissionMode,
  PluginSkillSummary,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import { PLUGIN_PERMISSION_OPTIONS } from "./plugin-meta";
import { resolveAgentEligibility } from "./skill-eligibility";
import { SkillRequiresBadges } from "./skill-requires-badges";

export interface PluginAgentEligibilityListProps {
  readonly agents: readonly PluginAgentBindingView[];
  readonly skills: readonly PluginSkillSummary[];
  readonly hasMcp: boolean;
  readonly mcpToolCount?: number;
  readonly canManage: boolean;
  readonly agentConnectable: boolean;
  readonly onUpdateBinding: (vars: {
    agentId: string;
    enabled: boolean;
    permissionMode: PluginPermissionMode;
  }) => void;
}

/**
 * 플러그인 상세 및 빌더 설정의 `에이전트 연결` 탭에서 공통 사용하는 오픈 행 리스트입니다.
 * 에이전트별 `활성 N / M` 배지와 펼침식 `스킬 | requires | 상태 | 사유 / 안내` 테이블을 제공합니다.
 */
export function PluginAgentEligibilityList({
  agents,
  skills,
  hasMcp,
  mcpToolCount = 0,
  canManage,
  agentConnectable,
  onUpdateBinding,
}: PluginAgentEligibilityListProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const toggleExpand = (agentId: string) => {
    setExpandedIds((prev) => ({ ...prev, [agentId]: !prev[agentId] }));
  };

  return (
    <section
      aria-label="에이전트 연결 목록"
      className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface"
    >
      {agents.map((agent) => {
        const eligibility = resolveAgentEligibility(agent, skills);
        const expanded = Boolean(expandedIds[agent.agentId]);
        const controlsDisabled = !canManage || !agentConnectable;
        const checked = agentConnectable && agent.enabled;
        const hasSkillRows = agentConnectable && eligibility.totalSkillCount > 0;
        const canExpandTable =
          agentConnectable && (eligibility.rows.length > 0 || eligibility.ineligibleSkills.length > 0);
        const handleLabel = agent.handle
          ? agent.handle.startsWith("@")
            ? agent.handle
            : `@${agent.handle}`
          : null;

        return (
          <div key={agent.agentId} className="py-4 flex flex-col gap-3 min-w-0">
            <div
              className={`flex flex-wrap items-center justify-between gap-3 min-w-0 ${
                !agentConnectable ? "opacity-55" : ""
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <BotAvatar
                  shape={agent.avatarShape}
                  color={agent.avatarColor}
                  avatarStyle={agent.avatarStyle}
                  avatarUrl={agent.avatarUrl}
                  dominantColor={agent.avatarDominantColor}
                  name={agent.name}
                  size="s"
                  className="!w-9 !h-9 !rounded-[10px] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="text-[13.5px] font-medium text-normal truncate">
                      {agent.name}
                    </span>
                    <Badge color="neutral" variant="filled" size="xs" shape="rounded">
                      AI
                    </Badge>
                    {handleLabel ? (
                      <span className="text-[12px] font-mono text-quiet truncate">
                        {handleLabel}
                      </span>
                    ) : null}
                    {hasSkillRows ? (
                      <Badge
                        color={eligibility.eligibleSkillCount > 0 ? "success" : "neutral"}
                        variant="filled"
                        size="xs"
                        shape="rounded"
                        className="tabular-nums whitespace-nowrap"
                      >
                        활성 {eligibility.eligibleSkillCount} / {eligibility.totalSkillCount}
                      </Badge>
                    ) : null}
                    {agentConnectable && hasMcp ? (
                      <Badge
                        color="info"
                        variant="filled"
                        size="xs"
                        shape="rounded"
                        className="tabular-nums whitespace-nowrap"
                      >
                        {mcpToolCount > 0 ? `MCP ${mcpToolCount}개 도구` : "MCP"}
                      </Badge>
                    ) : null}
                  </div>

                  {canExpandTable ? (
                    <Button
                      variant="plain"
                      size="xs"
                      className="!h-6 !px-0 mt-1 text-[12px] font-normal text-quiet hover:text-normal tabular-nums"
                      end={
                        <Icon
                          name={expanded ? "chevron-down" : "chevron-right"}
                          size={13}
                        />
                      }
                      onClick={() => toggleExpand(agent.agentId)}
                    >
                      {eligibility.ineligibleSkills.length > 0
                        ? `미충족 ${eligibility.ineligibleSkills.length}개 사유 ${
                            expanded ? "접기" : "보기"
                          }`
                        : `스킬 자격 목록 ${expanded ? "접기" : "보기"}`}
                    </Button>
                  ) : agent.description ? (
                    <p className="text-[12px] text-quiet truncate m-0 mt-0.5">
                      {agent.description}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 ml-auto">
                <div className="w-[128px]">
                  <Select
                    variant="filled"
                    size="s"
                    aria-label={`${agent.name} 권한`}
                    value={agent.permissionMode}
                    disabled={controlsDisabled}
                    onChange={(e) =>
                      onUpdateBinding({
                        agentId: agent.agentId,
                        enabled: agent.enabled,
                        permissionMode: e.target.value as PluginPermissionMode,
                      })
                    }
                  >
                    {PLUGIN_PERMISSION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <Switch
                  size="s"
                  checked={checked}
                  aria-label={`${agent.name} 연결 전환`}
                  disabled={controlsDisabled}
                  onChange={(e) =>
                    onUpdateBinding({
                      agentId: agent.agentId,
                      enabled: e.target.checked,
                      permissionMode: agent.permissionMode,
                    })
                  }
                />
              </div>
            </div>

            {expanded && canExpandTable ? (
              <div className="min-w-0 pt-1">
                <Table size="s" layout="fixed" className="w-full">
                  <thead>
                    <tr>
                      <th className="w-[28%]">스킬</th>
                      <th className="w-[26%]">requires</th>
                      <th className="w-[12%] whitespace-nowrap">상태</th>
                      <th className="w-[34%]">사유 / 안내</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(eligibility.rows.length > 0
                      ? eligibility.rows
                      : eligibility.ineligibleSkills.map((item) => ({
                          slug: item.slug,
                          title: item.title,
                          requires: item.requires,
                          eligible: false,
                          isFree: false,
                          missing: item.missing,
                        }))
                    ).map((row) => (
                      <tr key={row.slug}>
                        <td className="font-mono text-[12px] text-normal truncate" title={row.slug}>
                          {row.slug}
                        </td>
                        <td>
                          <SkillRequiresBadges
                            requires={row.requires}
                            tone={row.eligible ? "default" : "missing"}
                          />
                        </td>
                        <td className="whitespace-nowrap">
                          <Badge
                            color={row.eligible ? "success" : "neutral"}
                            variant="filled"
                            size="xs"
                            shape="rounded"
                          >
                            {row.eligible ? "활성" : "비활성"}
                          </Badge>
                        </td>
                        <td className="text-[12px] text-quiet break-keep">
                          {row.eligible ? (
                            row.isFree ? (
                              "추가 도구 없이 즉시 사용 가능"
                            ) : (
                              "에이전트가 요구 역량을 모두 충족해요"
                            )
                          ) : (
                            <span>
                              에이전트에{" "}
                              <span className="font-mono text-normal">
                                {row.missing.join(", ")}
                              </span>{" "}
                              필요
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
