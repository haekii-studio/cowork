import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Checkbox,
  Select,
  Spinner,
  Switch,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  PluginDetailView,
  PluginPermissionMode,
  PluginSummaryView,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { PluginIconTile } from "./plugin-icon-tile";
import { PLUGIN_PERMISSION_OPTIONS } from "./plugin-meta";
import {
  resolveAgentEligibility,
  summarizeSkillsRequires,
} from "./skill-eligibility";

export interface InstallPluginDialogResult {
  readonly plugin: PluginDetailView;
  readonly oauthCredentials: {
    clientId: string;
    clientSecret: string;
  } | null;
  readonly connectedAgentCount: number;
}

export interface InstallPluginDialogProps {
  readonly open: boolean;
  readonly plugin: PluginSummaryView | PluginDetailView | null;
  readonly onClose: () => void;
  readonly onInstalled?: (result: InstallPluginDialogResult) => void;
}

interface AgentDraftSelection {
  enabled: boolean;
  permissionMode: PluginPermissionMode;
}

function defaultPermissionFor(plugin: PluginSummaryView | PluginDetailView): PluginPermissionMode {
  return plugin.hasMcp || (plugin.mcpServers?.length ?? 0) > 0 ? "ask_write" : "read_only";
}

/**
 * 플러그인 `+ 추가` 클릭 시 열리는 경량 온보딩 모달입니다 (ADR-0020).
 * UI 사이드바 표시 여부, 웹 에이전트 즉시 연결 및 스킬 자격 미충족 사유,
 * 도구 필요 스킬의 로컬 코딩 에이전트 설치 프롬프트를 한 번에 안내합니다.
 */
export function InstallPluginDialog({
  open,
  plugin,
  onClose,
  onInstalled,
}: InstallPluginDialogProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [showInSidebar, setShowInSidebar] = useState(true);
  const [agentDrafts, setAgentDrafts] = useState<Record<string, AgentDraftSelection>>({});
  const [expandedMissing, setExpandedMissing] = useState<Record<string, boolean>>({});

  const skills = useMemo(() => plugin?.skills ?? [], [plugin?.skills]);
  const skillSummary = useMemo(() => summarizeSkillsRequires(skills), [skills]);
  const hasUi = Boolean(plugin?.hasUi || plugin?.capabilities.includes("ui") || plugin?.launchUrl);
  const hasMcp = Boolean(
    plugin?.hasMcp ||
      (plugin?.mcpServers?.length ?? 0) > 0 ||
      plugin?.capabilities.includes("mcp") ||
      plugin?.mcpUrl,
  );
  const hasSkill = Boolean(
    plugin?.hasSkill ||
      skills.length > 0 ||
      (typeof plugin?.skillCount === "number" && plugin.skillCount > 0),
  );
  const hasAgentPayload = hasSkill || hasMcp;
  const isUiOnly = hasUi && !hasAgentPayload;

  const agentsQuery = useQuery({
    queryKey: plugin
      ? coworkQueryKeys.pluginAgents(plugin.slug, plugin.itemType)
      : ["plugins", "agents", "none"],
    queryFn: () => coworkApi.plugins.listAgents(plugin!.slug, plugin!.itemType),
    enabled: Boolean(open && plugin && hasAgentPayload),
  });

  const resolvedHasSkill = agentsQuery.data?.hasSkill ?? hasSkill;
  const resolvedHasMcp = agentsQuery.data?.hasMcp ?? hasMcp;
  const resolvedHasAgentPayload = agentsQuery.data?.agentConnectable ?? hasAgentPayload;
  const agents = useMemo(() => agentsQuery.data?.agents ?? [], [agentsQuery.data?.agents]);
  const canManageAgents = agentsQuery.data?.canManage ?? true;
  const defaultPerm = plugin ? defaultPermissionFor(plugin) : "read_only";

  const selectedAgents = useMemo(() => {
    if (!resolvedHasAgentPayload) return [];
    return agents
      .filter((agent) => agentDrafts[agent.agentId]?.enabled)
      .map((agent) => ({
        agentId: agent.agentId,
        name: agent.name,
        permissionMode: agentDrafts[agent.agentId]?.permissionMode ?? defaultPerm,
      }));
  }, [agentDrafts, agents, defaultPerm, resolvedHasAgentPayload]);

  const resetAndClose = () => {
    setShowInSidebar(true);
    setAgentDrafts({});
    setExpandedMissing({});
    onClose();
  };

  const installMutation = useMutation({
    mutationFn: async () => {
      if (!plugin) {
        throw new Error("추가할 플러그인을 찾을 수 없어요.");
      }

      const installRes = await coworkApi.plugins.install(plugin.slug, {
        itemType: plugin.itemType,
        pinned: hasUi ? showInSidebar : true,
      });

      const failures: string[] = [];
      let connectedCount = 0;

      for (const target of selectedAgents) {
        try {
          await coworkApi.plugins.updateAgentBinding(plugin.slug, target.agentId, {
            itemType: plugin.itemType,
            enabled: true,
            permissionMode: target.permissionMode,
          });
          connectedCount += 1;
        } catch (err) {
          const reason = err instanceof ProblemDetailsError ? err.message : "연결 실패";
          failures.push(`${target.name}: ${reason}`);
        }
      }

      return {
        plugin: installRes.plugin,
        oauthCredentials: installRes.oauthCredentials,
        connectedAgentCount: connectedCount,
        failures,
      };
    },
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appDetail(res.plugin.slug) }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appFavorites }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
      ]);

      if (res.failures.length > 0) {
        toast.show({
          title: `'${res.plugin.title}' 플러그인은 추가했지만 일부 에이전트 연결에 실패했어요.`,
          description: res.failures.join(" · "),
          color: "warning",
        });
      } else if (res.connectedAgentCount > 0) {
        toast.show({
          title: `'${res.plugin.title}' 추가 및 에이전트 ${res.connectedAgentCount}명 연결을 완료했어요.`,
          color: "success",
        });
      } else {
        toast.show({
          title: `'${res.plugin.title}' 플러그인을 추가했어요.`,
          color: "success",
        });
      }

      onInstalled?.({
        plugin: res.plugin,
        oauthCredentials: res.oauthCredentials,
        connectedAgentCount: res.connectedAgentCount,
      });
      resetAndClose();
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "플러그인을 추가하지 못했어요.",
        color: "danger",
      });
    },
  });

  const handleCopyPrompt = async () => {
    if (!plugin) return;
    const prompt = `Cowork 플러그인에서 '${plugin.canonicalKey}' 패키지를 이 프로젝트에 설치해 줘`;
    try {
      await navigator.clipboard.writeText(prompt);
      toast.show({ title: "로컬 설치 프롬프트를 복사했어요.", color: "success" });
    } catch {
      toast.show({ title: "복사에 실패했어요.", color: "warning" });
    }
  };

  const toggleAgent = (agentId: string, checked: boolean) => {
    setAgentDrafts((prev) => ({
      ...prev,
      [agentId]: {
        enabled: checked,
        permissionMode: prev[agentId]?.permissionMode ?? defaultPerm,
      },
    }));
  };

  const changeAgentPermission = (agentId: string, permissionMode: PluginPermissionMode) => {
    setAgentDrafts((prev) => ({
      ...prev,
      [agentId]: {
        enabled: prev[agentId]?.enabled ?? true,
        permissionMode,
      },
    }));
  };

  const toggleMissingExpanded = (agentId: string) => {
    setExpandedMissing((prev) => ({
      ...prev,
      [agentId]: !prev[agentId],
    }));
  };

  return (
    <ResponsiveFormDialog
      id="cowork-install-plugin-dialog"
      open={open && Boolean(plugin)}
      label={plugin ? `${plugin.title} 추가하기` : "플러그인 추가하기"}
      size="m"
      onClose={resetAndClose}
    >
      {plugin ? (
        <div className="flex flex-col min-w-0">
          {/* 헤더 */}
          <div className="pb-4 border-b border-surface flex items-start justify-between gap-4 min-w-0">
            <div className="flex items-start gap-3 min-w-0">
              <PluginIconTile
                slug={plugin.slug}
                title={plugin.title}
                itemType={plugin.itemType}
                iconUrl={plugin.iconUrl}
                capabilities={plugin.capabilities}
                tags={plugin.tags}
                size="md"
              />
              <div className="min-w-0">
                <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal m-0 truncate">
                  {plugin.title} 추가하기
                </h2>
                <p className="text-[12.5px] leading-[18px] text-quiet m-0 mt-0.5 break-keep">
                  {plugin.description}
                </p>
              </div>
            </div>
            <Button
              variant="plain"
              size="xs"
              aria-label="창 닫기"
              className="!w-7 !h-7 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
              onClick={resetAndClose}
            >
              <Icon name="close" size={15} />
            </Button>
          </div>

          {/* 본문 섹션 */}
          <div className="divide-y divide-surface/70 min-w-0">
            {hasUi ? (
              <section className="py-4 flex items-center justify-between gap-4 min-w-0">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[13.5px] font-medium text-normal m-0">사이드바에 앱 표시</p>
                  <p className="text-[12px] leading-[17px] text-quiet m-0 break-keep">
                    좌측 플러그인 섹션에 바로가기 아이콘을 추가하고 OAuth SSO를 활성화해요.
                  </p>
                </div>
                <Switch
                  size="s"
                  checked={showInSidebar}
                  aria-label="사이드바에 앱 표시"
                  onChange={(e) => setShowInSidebar(e.target.checked)}
                />
              </section>
            ) : null}

            {resolvedHasAgentPayload ? (
              <section className="py-4 flex flex-col gap-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-normal">
                    웹 에이전트에 바로 연결
                  </span>
                  <span className="text-[12px] text-quiet">
                    미충족 스킬은 자동으로 제외돼요
                  </span>
                </div>

                {agentsQuery.isLoading ? (
                  <div className="py-6 flex items-center justify-center">
                    <Spinner size="s" label="에이전트 목록 불러오는 중" />
                  </div>
                ) : agentsQuery.isError ? (
                  <p className="text-[12.5px] text-quiet m-0 py-2">
                    에이전트 목록을 불러오지 못했어요. 플러그인을 먼저 추가한 뒤 나중에 연결할 수 있어요.
                  </p>
                ) : agents.length === 0 ? (
                  <p className="text-[12.5px] text-quiet m-0 py-2">
                    연결할 워크스페이스 에이전트가 아직 없어요.
                  </p>
                ) : (
                  <div className="max-h-[260px] overflow-y-auto divide-y divide-surface/70 border-t border-b border-surface min-w-0">
                    {agents.map((agent) => {
                      const draft = agentDrafts[agent.agentId] ?? {
                        enabled: false,
                        permissionMode: defaultPerm,
                      };
                      const eligibility = resolveAgentEligibility(agent, skills);
                      const isExpanded = Boolean(expandedMissing[agent.agentId]);

                      return (
                        <div key={agent.agentId} className="py-3 flex flex-col gap-2 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div className="min-w-0 flex-1 flex flex-col gap-1">
                                <label className="flex items-center gap-3 min-w-0 cursor-pointer">
                                  <Checkbox
                                    size="s"
                                    checked={draft.enabled}
                                    disabled={!canManageAgents || installMutation.isPending}
                                    aria-label={`${agent.name} 연결 선택`}
                                    className="shrink-0"
                                    onChange={(e) => toggleAgent(agent.agentId, e.target.checked)}
                                  />
                                  <BotAvatar
                                    shape={agent.avatarShape}
                                    color={agent.avatarColor}
                                    avatarStyle={agent.avatarStyle}
                                    avatarUrl={agent.avatarUrl}
                                    dominantColor={agent.avatarDominantColor}
                                    name={agent.name}
                                    size="s"
                                    className="!w-8 !h-8 !rounded-[9px] shrink-0"
                                  />
                                  <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
                                    <span className="text-[13px] font-medium text-normal truncate">
                                      {agent.name}
                                    </span>
                                    {agent.handle ? (
                                      <span className="text-[11.5px] font-mono text-quiet truncate">
                                        {agent.handle.startsWith("@")
                                          ? agent.handle
                                          : `@${agent.handle}`}
                                      </span>
                                    ) : null}
                                  </div>
                                </label>

                                <div className="pl-[68px] flex flex-wrap items-center gap-1.5">
                                  {resolvedHasSkill && eligibility.totalSkillCount > 0 ? (
                                    <Badge
                                      color={
                                        eligibility.eligibleSkillCount > 0 ? "success" : "neutral"
                                      }
                                      variant="filled"
                                      size="xs"
                                      shape="rounded"
                                      className="tabular-nums"
                                    >
                                      스킬 {eligibility.eligibleSkillCount} /{" "}
                                      {eligibility.totalSkillCount} 활성
                                    </Badge>
                                  ) : null}
                                  {resolvedHasMcp ? (
                                    <Badge
                                      color="info"
                                      variant="filled"
                                      size="xs"
                                      shape="rounded"
                                      className="tabular-nums"
                                    >
                                      {typeof plugin.mcpToolCount === "number" &&
                                      plugin.mcpToolCount > 0
                                        ? `MCP ${plugin.mcpToolCount}개 도구`
                                        : "MCP"}
                                    </Badge>
                                  ) : null}
                                  {eligibility.ineligibleSkills.length > 0 ? (
                                    <Button
                                      variant="plain"
                                      size="xs"
                                      className="!h-5 !px-1.5 text-[11px] font-medium text-warning-on-quiet bg-warning-quiet rounded-selector tabular-nums"
                                      onClick={() => toggleMissingExpanded(agent.agentId)}
                                    >
                                      {eligibility.ineligibleSkills.length}개 미충족{" "}
                                      {isExpanded ? "접기" : "사유 보기"}
                                    </Button>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            <div className="w-[120px] shrink-0">
                              <Select
                                variant="outlined"
                                size="s"
                                aria-label={`${agent.name} 권한`}
                                value={draft.permissionMode}
                                disabled={
                                  !draft.enabled || !canManageAgents || installMutation.isPending
                                }
                                onChange={(e) =>
                                  changeAgentPermission(
                                    agent.agentId,
                                    e.target.value as PluginPermissionMode,
                                  )
                                }
                              >
                                {PLUGIN_PERMISSION_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </div>

                          {isExpanded && eligibility.ineligibleSkills.length > 0 ? (
                            <div className="ml-8 pl-3 border-l-2 border-surface flex flex-col gap-1 text-[12px] text-quiet">
                              {eligibility.ineligibleSkills.map((entry) => (
                                <div
                                  key={entry.slug}
                                  className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0"
                                >
                                  <span className="font-mono text-normal">{entry.slug}</span>
                                  <span>—</span>
                                  <span className="font-mono">{entry.missing.join(", ")}</span>
                                  <span>필요</span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : isUiOnly ? (
              <section className="py-4 flex items-start gap-2.5 text-[12.5px] leading-[18px] text-quiet">
                <Icon name="monitor" size={16} className="text-quiet shrink-0 mt-0.5" />
                <span className="break-keep">
                  현재 앱 화면만 포함되어 있어 사이드바에 바로 추가해요. 나중에 원본 Git 저장소에
                  스킬이나 MCP를 추가하면 자동으로 동기화돼요.
                </span>
              </section>
            ) : (
              <section className="py-4 flex items-start gap-2.5 text-[12.5px] leading-[18px] text-quiet">
                <Icon name="info" size={16} className="text-quiet shrink-0 mt-0.5" />
                <span className="break-keep">
                  등록된 스킬이나 MCP가 아직 없어요. 구성 요소에서 추가하면 에이전트에도 연결할 수
                  있어요.
                </span>
              </section>
            )}

            {skillSummary.toolCount > 0 ? (
              <section className="py-4 flex flex-wrap items-center justify-between gap-3 min-w-0">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[12.5px] font-semibold text-normal m-0">
                    로컬 코딩 에이전트에서도 쓰시나요?
                  </p>
                  <p className="text-[12px] text-quiet m-0 break-keep">
                    Claude Code · Codex · Antigravity 프로젝트에는 스킬 {skillSummary.total}개
                    전체를 설치할 수 있어요.
                  </p>
                </div>
                <Button
                  variant="outlined"
                  size="xs"
                  start={<Icon name="copy" size={13} />}
                  className="shrink-0"
                  onClick={() => void handleCopyPrompt()}
                >
                  프롬프트 복사
                </Button>
              </section>
            ) : null}
          </div>

          {/* 푸터 */}
          <div className="pt-4 border-t border-surface flex items-center justify-end gap-2">
            <Button
              variant="outlined"
              size="m"
              disabled={installMutation.isPending}
              onClick={resetAndClose}
            >
              취소
            </Button>
            <Button
              color="brand"
              size="m"
              loading={installMutation.isPending}
              onClick={() => installMutation.mutate()}
            >
              {isUiOnly ? "사이드바에 추가" : "추가 완료"}
            </Button>
          </div>
        </div>
      ) : null}
    </ResponsiveFormDialog>
  );
}
