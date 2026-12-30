import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Callout, Combobox, Popover, SegmentedControl, Select, Spinner, Textarea, useToast } from "@haekii-studio/ui-react";
import {
  AGENT_ENGINE_META,
  normalizeAgentHandle,
  resolveAgentExtras,
  type AgentEngine,
  type AgentInvokeScope,
  type AgentThinkingLevel,
} from "@/features/admin";
import { AgentConnectPluginModal } from "@/features/admin/agent-connect-plugin-modal";
import { AgentContextBudgetCard } from "@/features/admin/agent-context-budget-card";
import { PLUGIN_PERMISSION_OPTIONS } from "@/features/plugins";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AssistantProfileView,
  ContextBudgetConnectedPluginView,
  LlmProviderView,
  PluginPermissionMode,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { CrewAvatarPicker, type CrewAvatarValue } from "@/shared/ui/crew-avatar-picker";
import { resolveBotAvatarSpec } from "@/shared/ui/crew-avatars";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon, type IconName } from "@/shared/ui/icon";

type StudioTab = "basic" | "runtime" | "connections";

const ROLE_PRESETS: ReadonlyArray<{ id: string; label: string; text: string }> = [
  {
    id: "onboarding",
    label: "온보딩 안내",
    text: "사내 가이드와 지식베이스 문서를 기준으로 신규 팀원의 질문에 차분하게 답해요. 핵심 안내를 3줄로 요약하고, 모르는 내용은 추측하지 않고 담당 팀을 안내해요.",
  },
  {
    id: "security",
    label: "보안 검토",
    text: "보안 정책과 시크릿 관리 규칙을 기준으로 코드, 문서, 요청의 위반 가능성을 먼저 짚고 안전한 대안을 3줄 이내로 제안해요.",
  },
  {
    id: "briefing",
    label: "주간 브리핑",
    text: "핵심 변경 사항을 완료, 진행 중, 의사결정 필요 세 단락으로 간결하게 정리하고 관련 문서 ID를 함께 표기해요.",
  },
];

const THINKING_LEVELS: readonly AgentThinkingLevel[] = ["꺼짐", "낮음", "보통", "높음"];
const INVOKE_SCOPES: readonly AgentInvokeScope[] = ["전체", "지정 팀", "초대 방"];

function engineIcon(engine: AgentEngine): IconName {
  if (engine === "claude_code") return "code";
  if (engine === "codex") return "server";
  if (engine === "custom_acp") return "link";
  return "sparkles";
}

export const Route = createFileRoute("/_app/admin/agents_/$botId")({
  validateSearch: (search: Record<string, unknown>): { tab?: StudioTab } => {
    if (search.tab === "runtime" || search.tab === "connections") {
      return { tab: search.tab };
    }
    return {};
  },
  component: AdminAgentStudioPage,
});

/**
 * 4-C / 4-CM / 4-C2 / 4-C2M / 4-C3 / 4-C3M.
 * 관리자 · 에이전트 상세 스튜디오 (기본정보 | 실행 | 연결).
 */
function AdminAgentStudioPage() {
  const { botId } = Route.useParams();
  const { tab: searchTab } = Route.useSearch();
  const activeTab: StudioTab = searchTab ?? "basic";

  const botQuery = useQuery({
    queryKey: coworkQueryKeys.assistantBot(botId),
    queryFn: () => coworkApi.assistant.getBot(botId),
  });
  const providersQuery = useQuery({
    queryKey: coworkQueryKeys.llmProviders,
    queryFn: () => coworkApi.llmProviders.list(),
  });

  if (botQuery.isLoading) {
    return (
      <div className="cowork-v2-page items-center justify-center py-20">
        <Spinner label="에이전트 정보 불러오는 중" />
      </div>
    );
  }

  if (botQuery.isError || !botQuery.data) {
    return (
      <div className="cowork-v2-page px-5 md:px-10 py-10 flex flex-col gap-4">
        <Link
          to="/admin/agents"
          className="inline-flex items-center gap-1 text-[13px] text-quiet hover:text-normal self-start"
        >
          <Icon name="arrow-left" size={14} />
          <span>에이전트</span>
        </Link>
        <Callout color="danger" size="s">
          <p>에이전트 정보를 불러오지 못했어요.</p>
        </Callout>
      </div>
    );
  }

  return (
    <AgentStudioEditor
      key={`${botQuery.data.id}-${botQuery.data.updatedAt}`}
      routeBotId={botId}
      bot={botQuery.data}
      providers={providersQuery.data ?? []}
      activeTab={activeTab}
    />
  );
}

function AgentStudioEditor({
  routeBotId,
  bot,
  providers,
  activeTab,
}: {
  routeBotId: string;
  bot: AssistantProfileView;
  providers: LlmProviderView[];
  activeTab: StudioTab;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const enabledProviders = useMemo(() => providers.filter((p) => p.enabled), [providers]);
  const initialExtras = useMemo(() => resolveAgentExtras(bot), [bot]);
  const initialAvatarSpec = useMemo(
    () =>
      resolveBotAvatarSpec({
        seed: bot.id,
        shape: bot.avatarShape,
        color: bot.avatarColor,
        style: bot.avatarStyle,
      }),
    [bot.id, bot.avatarShape, bot.avatarColor, bot.avatarStyle],
  );
  const initialProviderId =
    bot.preferredProviderId && enabledProviders.some((p) => p.id === bot.preferredProviderId)
      ? bot.preferredProviderId
      : bot.activeLlm.providerId && enabledProviders.some((p) => p.id === bot.activeLlm.providerId)
        ? bot.activeLlm.providerId
        : enabledProviders.find((p) => p.isDefault)?.id ?? enabledProviders[0]?.id ?? "";
  const initialProvider = enabledProviders.find((p) => p.id === initialProviderId) ?? null;
  const initialModel =
    bot.preferredModel || bot.activeLlm.model || initialProvider?.defaultModel || "";

  const [avatarDraft, setAvatarDraft] = useState<CrewAvatarValue>({
    member: initialAvatarSpec.member,
    style: initialAvatarSpec.style,
    bgColor: initialAvatarSpec.bgColor,
    avatarUrl: bot.avatarUrl,
    dominantColor: bot.avatarDominantColor ?? null,
  });
  const [name, setName] = useState(bot.name);
  const [handle, setHandle] = useState(initialExtras.handle);
  const [description, setDescription] = useState(bot.description);
  const [instructions, setInstructions] = useState(bot.systemInstructions);
  const [engine, setEngine] = useState<AgentEngine>(initialExtras.engine);
  const [acpEndpoint, setAcpEndpoint] = useState(initialExtras.acpEndpoint);
  const [selectedProviderId, setSelectedProviderId] = useState(initialProviderId);
  const [model, setModel] = useState(initialModel);
  const [useCustomModel, setUseCustomModel] = useState(false);
  const [customModel, setCustomModel] = useState("");
  const [thinkingLevel, setThinkingLevel] = useState<AgentThinkingLevel>(
    initialExtras.thinkingLevel,
  );
  const [invokeScope, setInvokeScope] = useState<AgentInvokeScope>(initialExtras.invokeScope);
  const [coreConn, setCoreConn] = useState(initialExtras.coreConnections);
  const [disabledEq, setDisabledEq] = useState<string[]>(initialExtras.disabledEquipmentKeys);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);

  const contextBudgetQuery = useQuery({
    queryKey: coworkQueryKeys.assistantBotContextBudget(bot.id),
    queryFn: () => coworkApi.assistant.getBotContextBudget(bot.id),
    enabled: activeTab === "connections",
  });

  const providerModelsQuery = useQuery({
    queryKey: coworkQueryKeys.llmProviderModels(selectedProviderId),
    queryFn: () => coworkApi.llmProviders.listModels(selectedProviderId),
    enabled: Boolean(selectedProviderId) && engine === "builtin",
    staleTime: 5 * 60 * 1000,
  });

  const selectedProvider = enabledProviders.find((p) => p.id === selectedProviderId) ?? null;

  const modelChoices = useMemo(() => {
    const items = new Map<string, string>();
    for (const m of providerModelsQuery.data?.models ?? []) {
      items.set(m.id, m.label || m.id);
    }
    if (selectedProvider?.defaultModel && !items.has(selectedProvider.defaultModel)) {
      items.set(selectedProvider.defaultModel, selectedProvider.defaultModel);
    }
    if (model && !items.has(model)) {
      items.set(model, model);
    }
    return Array.from(items.entries()).map(([id, label]) => ({ id, label }));
  }, [providerModelsQuery.data, selectedProvider, model]);

  const resolvedModel = useCustomModel ? customModel.trim() : model;

  const handleRefreshModels = async () => {
    if (!selectedProviderId) return;
    try {
      const fresh = await coworkApi.llmProviders.listModels(selectedProviderId, { refresh: true });
      queryClient.setQueryData(coworkQueryKeys.llmProviderModels(selectedProviderId), fresh);
      if (fresh.source === "remote") {
        toast.show({ title: `${fresh.models.length}개 모델을 불러왔어요.`, color: "success" });
      } else if (fresh.errorMessage) {
        toast.show({ title: "기본 모델로 표시 중", description: fresh.errorMessage, color: "neutral" });
      }
    } catch (err) {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "모델 목록 새로고침에 실패했어요.",
        color: "danger",
      });
    }
  };

  const isDirty =
    avatarDraft.bgColor !== initialAvatarSpec.bgColor ||
    avatarDraft.member !== initialAvatarSpec.member ||
    avatarDraft.style !== initialAvatarSpec.style ||
    avatarDraft.avatarUrl !== bot.avatarUrl ||
    avatarDraft.dominantColor !== (bot.avatarDominantColor ?? null) ||
    name !== bot.name ||
    handle !== initialExtras.handle ||
    description !== bot.description ||
    instructions !== bot.systemInstructions ||
    engine !== initialExtras.engine ||
    acpEndpoint !== initialExtras.acpEndpoint ||
    selectedProviderId !== initialProviderId ||
    resolvedModel !== initialModel ||
    thinkingLevel !== initialExtras.thinkingLevel ||
    invokeScope !== initialExtras.invokeScope ||
    coreConn.knowledge !== initialExtras.coreConnections.knowledge ||
    coreConn.feed !== initialExtras.coreConnections.feed ||
    coreConn.memory !== initialExtras.coreConnections.memory ||
    JSON.stringify(disabledEq) !== JSON.stringify(initialExtras.disabledEquipmentKeys);

  const switchTab = (next: StudioTab) => {
    void navigate({
      to: "/admin/agents/$botId",
      params: { botId: bot.publicId ?? bot.id },
      search: next === "basic" ? {} : { tab: next },
      replace: true,
    });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      await coworkApi.assistant.updateBot(bot.id, {
        name: name.trim() || bot.name,
        description: description.trim(),
        avatarShape: avatarDraft.member,
        avatarColor: avatarDraft.bgColor,
        avatarStyle: avatarDraft.style,
        avatarUrl: avatarDraft.avatarUrl,
        avatarDominantColor: avatarDraft.dominantColor,
        handle: normalizeAgentHandle(handle, bot.id),
        engine,
        acpEndpoint: acpEndpoint.trim(),
        thinkingLevel,
        invokeScope,
        coreConnections: coreConn,
        disabledEquipmentKeys: disabledEq,
        systemInstructions: instructions,
        preferredProviderId: selectedProviderId || null,
        preferredModel: resolvedModel || null,
      });
    },
    onSuccess: () => {
      const invalidations = [
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(routeBotId) }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.assistantBotContextBudget(bot.id),
        }),
      ];
      if (routeBotId !== bot.id) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(bot.id) }),
        );
      }
      void Promise.all(invalidations);
      toast.show({ title: "에이전트 설정을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "저장에 실패했어요.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => coworkApi.assistant.deleteBot(bot.id),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms }),
      ]);
      setDeleteOpen(false);
      toast.show({ title: "에이전트를 삭제했어요.", color: "success" });
      void navigate({ to: "/admin/agents" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const unequipMutation = useMutation({
    mutationFn: (canonicalKey: string) => coworkApi.assistant.unequipBot(bot.id, canonicalKey),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(routeBotId) }),
        queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.assistantBotContextBudget(bot.id),
        }),
      ]);
      if (routeBotId !== bot.id) {
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(bot.id) });
      }
      toast.show({ title: "연결을 해제했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "연결 해제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const updatePermissionMutation = useMutation({
    mutationFn: (vars: {
      plugin: ContextBudgetConnectedPluginView;
      permissionMode: PluginPermissionMode;
    }) =>
      coworkApi.plugins.updateAgentBinding(vars.plugin.slug, bot.id, {
        itemType: vars.plugin.itemType,
        enabled: !disabledEq.includes(vars.plugin.canonicalKey),
        permissionMode: vars.permissionMode,
      }),
    onSuccess: (_res, vars) => {
      void Promise.all([
        queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.assistantBotContextBudget(bot.id),
        }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(routeBotId) }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      ]);
      toast.show({ title: `${vars.plugin.title} 권한을 변경했어요.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "권한 변경에 실패했어요.",
        color: "danger",
      });
    },
  });

  const refreshPluginMcpMutation = useMutation({
    mutationFn: (plugin: ContextBudgetConnectedPluginView) =>
      coworkApi.plugins.refreshMcpTools(plugin.slug, { itemType: plugin.itemType }),
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.assistantBotContextBudget(bot.id),
        }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      ]);
      toast.show({
        title: `MCP 도구 ${res.totalToolCount}개를 새로고침했어요.`,
        color: res.warnings.length > 0 ? "warning" : "success",
        description: res.warnings.length > 0 ? res.warnings[0]?.reason : undefined,
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "MCP 도구 새로고침에 실패했어요.",
        color: "danger",
      });
    },
  });

  const handleReset = () => {
    setAvatarDraft({
      member: initialAvatarSpec.member,
      style: initialAvatarSpec.style,
      bgColor: initialAvatarSpec.bgColor,
      avatarUrl: bot.avatarUrl,
      dominantColor: bot.avatarDominantColor ?? null,
    });
    setName(bot.name);
    setHandle(initialExtras.handle);
    setDescription(bot.description);
    setInstructions(bot.systemInstructions);
    setEngine(initialExtras.engine);
    setAcpEndpoint(initialExtras.acpEndpoint);
    setModel(initialModel);
    setUseCustomModel(false);
    setCustomModel("");
    setThinkingLevel(initialExtras.thinkingLevel);
    setInvokeScope(initialExtras.invokeScope);
    setCoreConn(initialExtras.coreConnections);
    setDisabledEq(initialExtras.disabledEquipmentKeys);
  };

  const toggleEquipment = (canonicalKey: string, enabled: boolean) => {
    setDisabledEq((prev) => {
      const next = new Set(prev);
      if (enabled) next.delete(canonicalKey);
      else next.add(canonicalKey);
      return Array.from(next);
    });
  };

  const connectedPlugins: ContextBudgetConnectedPluginView[] = useMemo(() => {
    if (contextBudgetQuery.data?.connectedPlugins) {
      return contextBudgetQuery.data.connectedPlugins;
    }
    return bot.equipments.map((eq) => ({
      id: eq.id,
      canonicalKey: eq.canonicalKey,
      slug: eq.slug,
      itemType: eq.itemType,
      title: eq.title,
      description: eq.description,
      enabled: eq.enabled,
      permissionMode: eq.permissionMode ?? (eq.itemType === "mcp" ? "ask_write" : "read_only"),
      agentConnectable: true,
      skillCount: eq.itemType === "skill" || eq.itemType === "guide" ? 1 : 0,
      mcpServerCount: eq.itemType === "mcp" ? 1 : 0,
      mcpToolCount: 0,
      skillsTokenEstimate: 0,
      mcpToolsTokenEstimate: 0,
      totalPreloadTokens: 0,
      toolsSyncedAt: null,
      hasUi: eq.itemType === "app",
      hasSkill: eq.itemType === "skill" || eq.itemType === "guide",
      hasMcp: eq.itemType === "mcp",
      updatedAt: eq.updatedAt ?? eq.createdAt,
    }));
  }, [bot.equipments, contextBudgetQuery.data]);
  const engineShort = AGENT_ENGINE_META[engine].shortLabel;

  const renderTabs = (mobile = false) => (
    <div
      role="tablist"
      aria-label="에이전트 설정 항목"
      className={
        mobile
          ? "h-10 shrink-0 px-5 border-b border-surface grid grid-cols-3 bg-surface"
          : "mt-3 h-[40px] border-b border-surface flex items-center gap-6"
      }
    >
      {(
        [
          { id: "basic", label: "기본정보", icon: "user-id" },
          { id: "runtime", label: "실행", icon: "bolt" },
          { id: "connections", label: "연결", icon: "plug" },
        ] as const
      ).map((tab) => {
        const selected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => switchTab(tab.id)}
            className={`h-full inline-flex items-center ${mobile ? "justify-center" : ""} gap-1.5 border-b-2 text-[13px] font-medium transition-colors ${
              selected
                ? "border-brand text-normal"
                : "border-transparent text-quiet hover:text-normal"
            }`}
          >
            <Icon
              name={tab.icon}
              variant={selected ? "duotone" : "linear"}
              size={mobile ? 15 : 16}
              className={selected ? "text-normal" : "text-quiet"}
            />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="cowork-v2-page">
      {/* 데스크톱 헤더 */}
      <header className="hidden md:flex px-10 pt-8 pb-0 shrink-0 flex-col">
        <Link
          to="/admin/agents"
          className="inline-flex items-center gap-1 self-start text-[12px] leading-4 font-medium text-quiet hover:text-normal transition-colors"
        >
          <Icon name="arrow-left" size={13} />
          <span>에이전트</span>
        </Link>

        <div className="mt-1.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <BotAvatar
              shape={avatarDraft.member}
              color={avatarDraft.bgColor}
              avatarStyle={avatarDraft.style}
              avatarUrl={avatarDraft.avatarUrl}
              dominantColor={avatarDraft.dominantColor}
              size="xs"
            />
            <h1 className="text-[20px] leading-7 font-semibold tracking-[-0.025em] text-normal truncate">
              {name || "에이전트"}
            </h1>
            <span className="text-[12.5px] leading-4 text-quiet shrink-0">
              {handle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-selector bg-success-quiet text-[12px] font-medium text-success-on-quiet shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-success" />
              활성
            </span>
          </div>
        </div>

        {renderTabs(false)}
      </header>

      {/* 모바일 텔레그램식 헤더 */}
      <header className="cowork-mobile-bar md:hidden" data-no-fade="">
        <div className="cowork-mobile-bar-left">
          <Link
            to="/admin/agents"
            aria-label="에이전트 목록으로 돌아가기"
            className="cowork-liquid-glass-btn shrink-0"
          >
            <Icon name="arrow-left" size={18} />
          </Link>
        </div>
      </header>

      {/* 모바일 중앙 프로필 요약 */}
      <section
        aria-label="에이전트 요약"
        className="flex md:hidden bg-surface px-5 pt-[18px] pb-3.5 flex-col items-center text-center shrink-0"
      >
        <BotAvatar
          shape={avatarDraft.member}
          color={avatarDraft.bgColor}
          avatarStyle={avatarDraft.style}
          avatarUrl={avatarDraft.avatarUrl}
          dominantColor={avatarDraft.dominantColor}
          size="l"
        />
        <div className="mt-2.5 flex items-center justify-center gap-1.5 min-w-0 max-w-full">
          <h1 className="text-[19px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
            {name || "에이전트"}
          </h1>
          <span className="text-[12px] leading-4 text-quiet shrink-0">{handle}</span>
        </div>
        <div className="mt-1.5 flex items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-success-quiet text-[11.5px] font-medium text-success-on-quiet shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-success" />
            활성
          </span>
          <span className="text-[12px] leading-4 text-quiet truncate">
            {engineShort} · {model} · {thinkingLevel}
          </span>
        </div>
      </section>

      <div className="md:hidden">{renderTabs(true)}</div>

      {/* 본문 영역 */}
      <div className="flex-1 px-5 md:px-10 pt-4 md:pt-5 pb-28 md:pb-24 flex flex-col gap-5">
        {activeTab === "basic" ? (
          <>
            <CrewAvatarPicker
              crew="glyph"
              displayName={name || "에이전트"}
              value={avatarDraft}
              onChange={setAvatarDraft}
            />

            {/* 기본 정보 */}
            <div className="border-t border-surface pt-3.5 flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 md:gap-3">
                <label className="flex flex-col gap-1.5 min-w-0">
                  <span className="text-[12px] md:text-[13px] font-medium text-normal">이름</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="cowork-input h-9 md:h-10"
                  />
                </label>
                <label className="flex flex-col gap-1.5 min-w-0">
                  <span className="text-[12px] md:text-[13px] font-medium text-normal">핸들</span>
                  <input
                    type="text"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    className="cowork-input h-9 md:h-10 text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1.5 min-w-0">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">소개</span>
                <Textarea
                  rows={3}
                  resize="vertical"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="min-h-[84px] md:min-h-[104px]"
                />
              </label>
            </div>

            {/* 응답 지침 */}
            <div className="border-t border-surface pt-4 flex flex-col gap-2.5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-3">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <label
                    htmlFor="agent-instructions-input"
                    className="text-[12px] md:text-[13px] font-medium text-normal"
                  >
                    응답 지침
                  </label>
                  <span className="text-[12px] md:text-[12.5px] leading-4 text-quiet break-keep">
                    대화할 때마다 적용되는 역할, 말투, 답변 기준을 적어요.
                  </span>
                </div>
                <div role="group" aria-label="역할 프리셋" className="flex items-center gap-1.5 flex-wrap shrink-0">
                  {ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setInstructions(preset.text)}
                      className="min-h-9 md:min-h-0 h-9 md:h-7 px-2.5 rounded-full bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal text-[12px] font-medium transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <Textarea
                  id="agent-instructions-input"
                  rows={5}
                  resize="vertical"
                  maxLength={4000}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="min-h-[112px] md:min-h-[124px]"
                />
                <span className="self-end text-[11px] leading-4 text-quiet tabular-nums">
                  {instructions.length.toLocaleString("ko-KR")} / 4,000
                </span>
              </div>
            </div>

            {/* 위험 작업 */}
            <section
              aria-label="에이전트 삭제"
              className="border-t border-surface pt-5 flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-6"
            >
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">에이전트 삭제</span>
                <span className="text-[12px] md:text-[12.5px] leading-4 text-quiet break-keep">
                  에이전트 설정과 연결된 구성이 함께 삭제돼요. 되돌릴 수 없어요.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDeleteOpen(true)}
                className="w-full md:w-auto inline-flex items-center justify-center h-10 md:h-9 px-3.5 rounded-field bg-danger-quiet text-danger-on-quiet hover:opacity-90 text-[13px] font-medium transition-opacity shrink-0"
              >
                에이전트 삭제
              </button>
            </section>
          </>
        ) : activeTab === "runtime" ? (
          <>
            {/* 1. 실행 엔진 */}
            <section aria-label="실행 엔진" className="flex flex-col gap-2.5">
              <span className="text-[13px] font-medium text-normal">실행 엔진</span>
              <div role="radiogroup" aria-label="실행 엔진 선택" className="flex flex-col gap-1.5">
                {(["builtin", "claude_code", "codex", "custom_acp"] as const).map((id) => {
                  const meta = AGENT_ENGINE_META[id];
                  const selected = engine === id;
                  const connected = id !== "builtin" && Boolean(acpEndpoint.trim());
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setEngine(id)}
                      className={`w-full px-3.5 py-3 rounded-field flex items-center gap-3 text-left transition-colors ${
                        selected ? "bg-brand-quiet" : "bg-surface-raised/60 md:bg-transparent hover:bg-surface-hover active:bg-surface-active"
                      }`}
                    >
                      <span
                        className={
                          selected
                            ? "w-4 h-4 rounded-full border-[5px] border-brand bg-surface shrink-0"
                            : "w-4 h-4 rounded-full border border-quiet/40 bg-surface shrink-0"
                        }
                      />
                      <Icon
                        name={engineIcon(id)}
                        variant={selected ? "duotone" : "linear"}
                        size={16}
                        className={selected ? "text-normal shrink-0" : "text-quiet shrink-0"}
                      />
                      <div className="flex-1 min-w-0">
                        <span className="text-[13px] font-medium text-normal">
                          {meta.shortLabel}
                        </span>
                        <p className="text-[12px] leading-4 text-quiet mt-0.5">{meta.desc}</p>
                      </div>
                      {id === "builtin" ? (
                        <span className="text-[11px] leading-4 px-1.5 py-0.5 rounded-selector bg-surface text-quiet shrink-0">
                          {meta.badge}
                        </span>
                      ) : id === "custom_acp" ? (
                        <span className="text-[11px] leading-4 text-quiet shrink-0">
                          {meta.badge}
                        </span>
                      ) : connected ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success-on-quiet shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-success" />
                          연결됨
                        </span>
                      ) : (
                        <span className="text-[11px] leading-4 text-quiet shrink-0">미연결</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {engine !== "builtin" ? (
                <label className="mt-2 flex flex-col gap-1.5">
                  <span className="text-[12.5px] font-medium text-normal">
                    {engine === "custom_acp" ? "ACP 서버 주소" : "외부 러너 식별자"}
                  </span>
                  <input
                    type="text"
                    placeholder={
                      engine === "custom_acp"
                        ? "wss://runner.haekii.example/acp"
                        : "platform-runner-01"
                    }
                    value={acpEndpoint}
                    onChange={(e) => setAcpEndpoint(e.target.value)}
                    className="cowork-input font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
                  />
                </label>
              ) : null}
            </section>

            {/* 2. AI 키 · 모델 · 추론 강도 */}
            <section className="border-t border-surface pt-5 md:pt-6 flex flex-col gap-4 md:gap-5">
              {enabledProviders.length === 0 ? (
                <Callout color="info" size="s">
                  <p className="text-[12.5px]">
                    연결된 활성 AI 키가 없어요.{" "}
                    <Link
                      to="/admin/agents"
                      search={{ tab: "settings" }}
                      className="underline font-medium"
                    >
                      에이전트 설정
                    </Link>
                    에서 API 키를 먼저 등록해 주세요.
                  </p>
                </Callout>
              ) : (
                <>
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-6">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <label htmlFor="studio-provider-select" className="text-[13px] font-medium text-normal">
                        AI 키
                      </label>
                      <span className="hidden md:block text-[12.5px] leading-4 text-quiet">
                        응답에 사용할 연결된 API 키
                      </span>
                    </div>
                    <Select
                      id="studio-provider-select"
                      value={selectedProviderId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedProviderId(nextId);
                        const nextProv = enabledProviders.find((p) => p.id === nextId);
                        setUseCustomModel(false);
                        setCustomModel("");
                        setModel(nextProv?.defaultModel ?? "");
                      }}
                      className="md:w-[280px] shrink-0 text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),12.5px)]"
                    >
                      {enabledProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.providerType})
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-2 md:gap-6">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-[13px] font-medium text-normal">모델</span>
                      <span className="hidden md:block text-[12.5px] leading-4 text-quiet">
                        {providerModelsQuery.isFetching
                          ? "선택한 키의 모델 목록을 불러오는 중..."
                          : providerModelsQuery.data?.source === "remote"
                            ? `연결된 키에서 ${providerModelsQuery.data.models.length}개 모델을 확인했어요.`
                            : providerModelsQuery.data?.errorMessage ?? "기본 응답에 사용할 모델"}
                      </span>
                    </div>
                    <div className="md:w-[280px] shrink-0 flex flex-col gap-2">
                      <div className="flex items-center gap-1.5">
                        {useCustomModel || modelChoices.length === 0 ? (
                          <input
                            id="studio-model-input"
                            type="text"
                            aria-label="모델 ID 직접 입력"
                            placeholder="모델 ID 직접 입력"
                            value={useCustomModel ? customModel : model}
                            onChange={(e) => {
                              if (useCustomModel) setCustomModel(e.target.value);
                              else setModel(e.target.value);
                            }}
                            className="cowork-input flex-1 min-w-0 h-10 text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
                          />
                        ) : (
                          <div className="flex-1 min-w-0">
                            <Combobox
                              key={`studio-model-${selectedProviderId}-${modelChoices.length}`}
                              label="모델"
                              placeholder="모델 검색 또는 선택"
                              value={model || null}
                              options={modelChoices.map((m) => ({ value: m.id, label: m.label }))}
                              onValueChange={(next) => {
                                if (next) setModel(next);
                              }}
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          aria-label="모델 목록 새로고침"
                          title="모델 목록 새로고침"
                          disabled={providerModelsQuery.isFetching || !selectedProviderId}
                          onClick={() => void handleRefreshModels()}
                          className="cowork-btn-secondary h-10 w-10 px-0 shrink-0 inline-flex items-center justify-center"
                        >
                          <Icon
                            name="refresh"
                            size={15}
                            className={providerModelsQuery.isFetching ? "animate-spin" : undefined}
                          />
                        </button>
                      </div>
                      {modelChoices.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (useCustomModel) {
                              setUseCustomModel(false);
                            } else {
                              setUseCustomModel(true);
                              setCustomModel(model);
                            }
                          }}
                          className="self-start text-[12px] font-medium text-quiet hover:text-normal transition-colors"
                        >
                          {useCustomModel ? "목록에서 선택하기" : "모델 ID 직접 입력"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </>
              )}

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-6">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[13px] font-medium text-normal">추론 강도</span>
                  <span className="hidden md:block text-[12.5px] leading-4 text-quiet">
                    복잡한 요청의 사고 깊이
                  </span>
                </div>
                <div className="w-full md:w-[280px] shrink-0">
                  <SegmentedControl
                    label="추론 강도 선택"
                    size="m"
                    value={thinkingLevel}
                    onValueChange={(next) => setThinkingLevel(next as AgentThinkingLevel)}
                    options={THINKING_LEVELS.map((level) => ({ value: level, label: level }))}
                    style={{ width: "100%" }}
                  />
                </div>
              </div>
            </section>

            {/* 3. 호출 범위 */}
            <section className="border-t border-surface pt-5 md:pt-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-6">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[13px] font-medium text-normal">호출 범위</span>
                  <span className="hidden md:block text-[12.5px] leading-4 text-quiet">
                    이 에이전트를 부를 수 있는 공간
                  </span>
                </div>
                <div className="w-full md:w-[280px] shrink-0">
                  <SegmentedControl
                    label="호출 범위 선택"
                    size="m"
                    value={invokeScope}
                    onValueChange={(next) => setInvokeScope(next as AgentInvokeScope)}
                    options={INVOKE_SCOPES.map((scope) => ({ value: scope, label: scope }))}
                    style={{ width: "100%" }}
                  />
                </div>
              </div>
            </section>
          </>
        ) : (
          /* 탭 3: 연결 (4-I2B 2트랙 동적 예산 게이지 + 단일 연결된 플러그인 섹션) */
          <div className="flex flex-col gap-5">
            <AgentContextBudgetCard
              budget={contextBudgetQuery.data}
              loading={contextBudgetQuery.isLoading}
              coreConnections={coreConn}
              disabledEquipmentKeys={disabledEq}
            />

            <section
              aria-label="기본 연결"
              className="border-t border-surface pt-4 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet m-0">
                  기본 연결
                </h2>
                <span className="text-[12px] text-quiet">코어 워크스페이스 기능</span>
              </div>
              <div className="flex flex-col divide-y divide-surface/70">
                <div className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-field bg-info-quiet flex items-center justify-center shrink-0">
                      <Icon name="layers" variant="duotone" size={17} className="text-info-on-quiet" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[13.5px] font-medium text-normal truncate">
                        워크스페이스 지식
                      </span>
                      <span className="text-[12px] leading-4 text-quiet truncate">
                        문서 · 지식베이스 검색 및 변경 초안 제안
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="hidden sm:inline-flex text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-surface-lowered text-quiet whitespace-nowrap">
                      승인 후 쓰기
                    </span>
                    <CoworkToggle
                      checked={coreConn.knowledge}
                      ariaLabel="워크스페이스 지식 연결"
                      onChange={(next) => setCoreConn((prev) => ({ ...prev, knowledge: next }))}
                    />
                  </div>
                </div>

                <div className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-field bg-surface-lowered flex items-center justify-center shrink-0">
                      <Icon name="chat" size={17} className="text-normal" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[13.5px] font-medium text-normal truncate">팀 피드</span>
                      <span className="text-[12px] leading-4 text-quiet truncate">
                        최근 소식 조회 및 요약 보고서 게시
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="hidden sm:inline-flex text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-surface-lowered text-quiet whitespace-nowrap">
                      승인 후 쓰기
                    </span>
                    <CoworkToggle
                      checked={coreConn.feed}
                      ariaLabel="팀 피드 연결"
                      onChange={(next) => setCoreConn((prev) => ({ ...prev, feed: next }))}
                    />
                  </div>
                </div>

                <div className="py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-field bg-surface-lowered flex items-center justify-center shrink-0">
                      <Icon name="sparkles" size={17} className="text-normal" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[13.5px] font-medium text-normal truncate">장기 기억</span>
                      <span className="text-[12px] leading-4 text-quiet truncate">
                        대화에서 추출한 핵심 맥락 자동 참조 ·{" "}
                        <span className="tabular-nums">{bot.memoryCount} / 50</span>
                      </span>
                    </div>
                  </div>
                  <CoworkToggle
                    checked={coreConn.memory}
                    ariaLabel="장기 기억 연결"
                    onChange={(next) => setCoreConn((prev) => ({ ...prev, memory: next }))}
                  />
                </div>
              </div>
            </section>

            {/* 단일 통합 섹션: 연결된 플러그인 */}
            <section
              aria-label="연결된 플러그인"
              className="border-t border-surface pt-4 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet m-0">
                    연결된 플러그인
                  </h2>
                  <span className="text-[12px] text-quiet tabular-nums">
                    {connectedPlugins.length}개
                  </span>
                </div>
                <Button
                  variant="outlined"
                  size="s"
                  start={<Icon name="plus" size={14} />}
                  onClick={() => setConnectModalOpen(true)}
                >
                  플러그인 연결
                </Button>
              </div>

              {connectedPlugins.length === 0 ? (
                <p className="py-3 text-[13px] text-quiet m-0">
                  연결된 플러그인이 없어요.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-surface/70">
                  {connectedPlugins.map((plugin) => {
                    const enabled = !disabledEq.includes(plugin.canonicalKey);
                    const permLabel =
                      PLUGIN_PERMISSION_OPTIONS.find((o) => o.value === plugin.permissionMode)
                        ?.label ?? "쓰기 시 승인";
                    const menuId = `agent-plugin-menu-${plugin.id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

                    return (
                      <div
                        key={plugin.canonicalKey}
                        className="py-2.5 flex items-center justify-between gap-3 min-w-0"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className={`w-8 h-8 rounded-field flex items-center justify-center shrink-0 ${
                              plugin.hasMcp
                                ? "bg-info-quiet text-info-on-quiet"
                                : "bg-surface-lowered text-normal"
                            }`}
                          >
                            <Icon
                              name={plugin.hasMcp ? "link" : plugin.hasUi ? "layers" : "code"}
                              variant={enabled ? "duotone" : "linear"}
                              size={17}
                            />
                          </div>
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <Link
                              to="/plugins/$slug"
                              params={{ slug: plugin.slug }}
                              search={{ itemType: plugin.itemType }}
                              className="text-[13.5px] font-medium text-normal truncate hover:underline"
                            >
                              {plugin.title}
                            </Link>
                            {plugin.hasUi ? (
                              <Badge color="neutral" variant="filled" size="xs" shape="rounded">
                                화면
                              </Badge>
                            ) : null}
                            {plugin.skillCount > 0 ? (
                              <Badge
                                color="neutral"
                                variant="filled"
                                size="xs"
                                shape="rounded"
                                className="tabular-nums"
                              >
                                스킬 {plugin.skillCount}개
                              </Badge>
                            ) : null}
                            {plugin.hasMcp ? (
                              <Badge
                                color="neutral"
                                variant="filled"
                                size="xs"
                                shape="rounded"
                                className="tabular-nums"
                              >
                                {plugin.mcpToolCount > 0
                                  ? `MCP 도구 ${plugin.mcpToolCount}개`
                                  : "MCP"}
                              </Badge>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {plugin.totalPreloadTokens > 0 ? (
                            <span className="hidden md:inline font-mono text-[12px] leading-4 text-quiet tabular-nums whitespace-nowrap">
                              ~{plugin.totalPreloadTokens.toLocaleString("en-US")} 토큰
                            </span>
                          ) : null}
                          <Badge
                            color={plugin.permissionMode === "read_only" ? "neutral" : "warning"}
                            variant="filled"
                            size="xs"
                            shape="rounded"
                            className="hidden sm:inline-flex whitespace-nowrap"
                          >
                            {permLabel}
                          </Badge>
                          <CoworkToggle
                            checked={enabled}
                            ariaLabel={`${plugin.title} 활성화`}
                            onChange={(next) => toggleEquipment(plugin.canonicalKey, next)}
                          />
                          <Button
                            variant="plain"
                            size="xs"
                            popoverTarget={menuId}
                            aria-label={`${plugin.title} 메뉴`}
                            className="!w-8 !h-8 !p-0 text-quiet hover:text-normal shrink-0"
                          >
                            <Icon name="menu-dots-vertical" variant="solid" size={15} />
                          </Button>
                          <Popover
                            id={menuId}
                            label={`${plugin.title} 관리`}
                            placement="bottom"
                            style={{ positionArea: "block-end span-inline-start" }}
                          >
                            <div className="min-w-[184px] flex flex-col gap-0.5 py-0.5">
                              <Link
                                to="/plugins/$slug"
                                params={{ slug: plugin.slug }}
                                search={{ itemType: plugin.itemType }}
                                className="flex items-center gap-2 px-2.5 py-2 rounded-field text-[13px] text-normal hover:bg-surface-hover transition-colors"
                              >
                                <Icon name="external-link" size={14} className="text-quiet" />
                                <span>플러그인 상세 보기</span>
                              </Link>
                              {plugin.hasMcp ? (
                                <Button
                                  variant="plain"
                                  size="s"
                                  disabled={refreshPluginMcpMutation.isPending}
                                  className="justify-start !px-2.5 font-normal"
                                  start={<Icon name="refresh" size={14} className="text-quiet" />}
                                  onClick={() => refreshPluginMcpMutation.mutate(plugin)}
                                >
                                  MCP 도구 새로고침
                                </Button>
                              ) : null}
                              <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-quiet">
                                권한 모드
                              </div>
                              {PLUGIN_PERMISSION_OPTIONS.map((opt) => (
                                <Button
                                  key={opt.value}
                                  variant="plain"
                                  size="s"
                                  disabled={updatePermissionMutation.isPending}
                                  className="justify-between !px-2.5 font-normal"
                                  onClick={() =>
                                    updatePermissionMutation.mutate({
                                      plugin,
                                      permissionMode: opt.value,
                                    })
                                  }
                                >
                                  <span>{opt.label}</span>
                                  {plugin.permissionMode === opt.value ? (
                                    <Icon name="check" size={14} className="text-normal" />
                                  ) : null}
                                </Button>
                              ))}
                              <div className="my-1 h-px bg-[var(--hkui-sys-color-surface-border)]" />
                              <Button
                                variant="plain"
                                color="danger"
                                size="s"
                                disabled={unequipMutation.isPending}
                                className="justify-start !px-2.5 font-normal"
                                start={<Icon name="close" size={14} />}
                                onClick={() => unequipMutation.mutate(plugin.canonicalKey)}
                              >
                                연결 해제
                              </Button>
                            </div>
                          </Popover>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <p className="text-[12px] leading-4 text-quiet m-0">
                플러그인 단위로 연결되며, 등록된 스킬이나 MCP가 없는 플러그인은 에이전트 연결
                대상에서 제외돼요.
              </p>
            </section>
          </div>
        )}
      </div>

      <DirtyActionBar
        dirty={isDirty}
        saving={saveMutation.isPending}
        onReset={handleReset}
        onSave={() => saveMutation.mutate()}
      />

      <AgentConnectPluginModal
        open={connectModalOpen}
        botId={bot.id}
        equippedKeys={connectedPlugins.map((p) => p.canonicalKey)}
        budget={contextBudgetQuery.data}
        onClose={() => setConnectModalOpen(false)}
      />

      <DestructiveConfirmDialog
        open={deleteOpen}
        title="에이전트를 삭제할까요?"
        summary={
          <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center gap-3">
            <BotAvatar
              shape={avatarDraft.member}
              color={avatarDraft.bgColor}
              avatarStyle={avatarDraft.style}
              avatarUrl={avatarDraft.avatarUrl}
              dominantColor={avatarDraft.dominantColor}
              size="s"
            />
            <div className="flex flex-col min-w-0">
              <span className="text-[14px] font-medium text-normal truncate">{name}</span>
              <span className="text-[12px] text-quiet truncate">{handle}</span>
            </div>
          </div>
        }
        description="삭제하면 에이전트 설정과 연결된 구성뿐 아니라 모든 멤버와의 1:1 다이렉트 메시지(대화 기록·첨부·방 기억·예약 작업)도 함께 영구 삭제되며 되돌릴 수 없어요."
        confirmWord="삭제"
        confirmLabel="삭제"
        busy={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
}
