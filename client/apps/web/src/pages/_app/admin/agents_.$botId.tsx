import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BottomSheet, Callout, ModalDialog, Select, Spinner, Textarea, useToast } from "@haekii-studio/ui-react";
import {
  AGENT_ENGINE_META,
  normalizeAgentHandle,
  resolveAgentExtras,
  type AgentEngine,
  type AgentInvokeScope,
  type AgentThinkingLevel,
} from "@/features/admin";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AssistantEquipmentType,
  AssistantProfileView,
  LlmProviderView,
} from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import {
  BOT_AVATAR_COLORS,
  BOT_AVATAR_SHAPES,
  BotAvatar,
  resolveBotColorHex,
  resolveBotColorLabel,
  type BotAvatarMood,
} from "@/shared/ui/bot-avatar";
import { CoworkToggle } from "@/shared/ui/cowork-toggle";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon, type IconName } from "@/shared/ui/icon";

type StudioTab = "basic" | "runtime" | "connections";

const ROLE_PRESETS: ReadonlyArray<{ id: string; label: string; text: string }> = [
  {
    id: "onboarding",
    label: "온보딩 안내",
    text: "사내 가이드와 온톨로지 문서를 기준으로 신규 팀원의 질문에 차분하게 답해요. 핵심 안내를 3줄로 요약하고, 모르는 내용은 추측하지 않고 담당 팀을 안내해요.",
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
const CUSTOM_MODEL_OPTION = "__custom__";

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
      bot={botQuery.data}
      providers={providersQuery.data ?? []}
      activeTab={activeTab}
    />
  );
}

function AgentStudioEditor({
  bot,
  providers,
  activeTab,
}: {
  bot: AssistantProfileView;
  providers: LlmProviderView[];
  activeTab: StudioTab;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const enabledProviders = useMemo(() => providers.filter((p) => p.enabled), [providers]);
  const initialExtras = useMemo(() => resolveAgentExtras(bot), [bot]);
  const initialProviderId =
    bot.preferredProviderId && enabledProviders.some((p) => p.id === bot.preferredProviderId)
      ? bot.preferredProviderId
      : bot.activeLlm.providerId && enabledProviders.some((p) => p.id === bot.activeLlm.providerId)
        ? bot.activeLlm.providerId
        : enabledProviders.find((p) => p.isDefault)?.id ?? enabledProviders[0]?.id ?? "";
  const initialProvider = enabledProviders.find((p) => p.id === initialProviderId) ?? null;
  const initialModel =
    bot.preferredModel || bot.activeLlm.model || initialProvider?.defaultModel || "";

  const [mood, setMood] = useState<BotAvatarMood>("idle");
  const [color, setColor] = useState(bot.avatarColor === "cobalt" ? "blue" : bot.avatarColor);
  const [shape, setShape] = useState(bot.avatarShape);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(bot.avatarUrl);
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
  const [equipPickerType, setEquipPickerType] = useState<AssistantEquipmentType | null>(null);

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
    color !== (bot.avatarColor === "cobalt" ? "blue" : bot.avatarColor) ||
    shape !== bot.avatarShape ||
    avatarUrl !== bot.avatarUrl ||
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
      params: { botId: bot.id },
      search: next === "basic" ? {} : { tab: next },
      replace: true,
    });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      await coworkApi.assistant.updateBot(bot.id, {
        name: name.trim() || bot.name,
        description: description.trim(),
        avatarShape: shape,
        avatarColor: color,
        avatarUrl,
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
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(bot.id) }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
      ]);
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
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots });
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
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(bot.id) });
      toast.show({ title: "연결을 해제했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "연결 해제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      toast.show({ title: "1.5MB 이하 이미지만 올릴 수 있어요.", color: "danger" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setAvatarUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleReset = () => {
    setColor(bot.avatarColor === "cobalt" ? "blue" : bot.avatarColor);
    setShape(bot.avatarShape);
    setAvatarUrl(bot.avatarUrl);
    setName(bot.name);
    setHandle(initialExtras.handle);
    setDescription(bot.description);
    setInstructions(bot.systemInstructions);
    setEngine(initialExtras.engine);
    setAcpEndpoint(initialExtras.acpEndpoint);
    setModel(initialModel);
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

  const colorHex = resolveBotColorHex(color);
  const colorLabel = resolveBotColorLabel(color);
  const skills = bot.equipments.filter((e) => e.itemType === "skill");
  const mcps = bot.equipments.filter((e) => e.itemType === "mcp");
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
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={handlePhotoUpload}
      />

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
            <BotAvatar shape={shape} color={color} avatarUrl={avatarUrl} size="xs" />
            <h1 className="text-[20px] leading-7 font-semibold tracking-[-0.025em] text-normal truncate">
              {name || "에이전트"}
            </h1>
            <span className="font-mono text-[12.5px] leading-4 text-quiet shrink-0">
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
        <div className="relative w-[76px] h-[76px] flex items-center justify-center shrink-0">
          <div
            className="absolute inset-0 rounded-full transition-colors"
            style={{ backgroundColor: `${colorHex}1a` }}
          />
          <BotAvatar
            shape={shape}
            color={color}
            avatarUrl={avatarUrl}
            size="l"
            mood={mood}
            className="relative z-10 scale-[0.84]"
          />
        </div>
        <div className="mt-2.5 flex items-center justify-center gap-1.5 min-w-0 max-w-full">
          <h1 className="text-[19px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
            {name || "에이전트"}
          </h1>
          <span className="font-mono text-[12px] leading-4 text-quiet shrink-0">{handle}</span>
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
            {/* 데스크톱 도트 미리보기 무대 */}
            <section
              aria-label="캐릭터 미리보기 무대"
              className="hidden md:flex w-full h-[168px] rounded-[14px] border border-surface cowork-dot-stage px-6 flex-col items-center justify-center gap-3 shrink-0"
            >
              <div className="relative w-[96px] h-[96px] flex items-center justify-center shrink-0">
                <div
                  className="absolute inset-0 rounded-full transition-colors"
                  style={{ backgroundColor: `${colorHex}1a` }}
                />
                <BotAvatar
                  shape={shape}
                  color={color}
                  avatarUrl={avatarUrl}
                  size="l"
                  mood={mood}
                  className="relative z-10"
                />
              </div>
              <div
                role="group"
                aria-label="표정 미리보기"
                className="inline-flex items-center p-1 rounded-field bg-neutral-quiet/75 gap-1"
              >
                {(
                  [
                    { id: "idle", label: "기본" },
                    { id: "thinking", label: "생각 중" },
                    { id: "happy", label: "완료" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={mood === item.id}
                    onClick={() => setMood(item.id)}
                    className={
                      mood === item.id
                        ? "h-7 px-3.5 rounded-[5px] bg-surface text-normal border border-surface text-[12px] font-medium"
                        : "h-7 px-3.5 rounded-[5px] text-quiet hover:text-normal text-[12px] font-medium"
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>

            {/* 모바일 인라인 표정 행 */}
            <div className="flex md:hidden items-center justify-between gap-3">
              <span className="text-[12px] font-medium text-normal">표정</span>
              <div
                role="group"
                aria-label="표정 미리보기"
                className="inline-flex items-center p-1 rounded-field bg-surface-lowered gap-1"
              >
                {(
                  [
                    { id: "idle", label: "기본" },
                    { id: "thinking", label: "생각 중" },
                    { id: "happy", label: "완료" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={mood === item.id}
                    onClick={() => setMood(item.id)}
                    className={
                      mood === item.id
                        ? "min-h-9 md:min-h-0 h-9 md:h-7 px-3 rounded-[5px] bg-surface text-normal border border-surface text-[12px] font-medium"
                        : "min-h-9 md:min-h-0 h-9 md:h-7 px-3 rounded-[5px] text-quiet text-[12px] font-medium"
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 색상 피커 (10색) */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">색상</span>
                <span className="text-[12px] text-quiet">{colorLabel}</span>
              </div>
              <div className="grid grid-cols-5 md:grid-cols-10 gap-1.5 md:gap-2">
                {BOT_AVATAR_COLORS.map((c) => {
                  const selected = color === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={c.label}
                      aria-pressed={selected}
                      onClick={() => {
                        setColor(c.id);
                        setAvatarUrl(null);
                      }}
                      className={
                        selected
                          ? "min-h-9 md:min-h-0 h-9 md:h-8 rounded-[7px] flex items-center justify-center ring-2 ring-offset-1 md:ring-offset-2 ring-brand transition-all"
                          : "min-h-9 md:min-h-0 h-9 md:h-8 rounded-[7px] flex items-center justify-center hover:scale-[1.04] transition-all"
                      }
                      style={{ backgroundColor: c.fill }}
                    >
                      {selected ? (
                        <Icon
                          name="check"
                          size={14}
                          className={c.id === "amber" ? "text-normal" : "text-white"}
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 모양 피커 (16실루엣) */}
            <div className="border-t border-surface pt-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">모양</span>
                <div className="flex items-center gap-2">
                  {avatarUrl ? (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl(null)}
                      className="text-[11.5px] font-medium text-quiet hover:text-normal"
                    >
                      기본 모양으로
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 min-h-9 md:min-h-0 px-2 md:px-1.5 py-1 md:py-0.5 rounded-selector text-[12px] font-medium text-quiet hover:text-normal hover:bg-brand-quiet transition-colors"
                  >
                    <Icon name="upload" size={14} />
                    <span>사진 업로드</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 md:grid-cols-8 gap-1.5 md:gap-2">
                {BOT_AVATAR_SHAPES.map((s) => {
                  const selected = shape === s.id && !avatarUrl;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      title={s.label}
                      aria-label={`${s.label} 실루엣`}
                      aria-pressed={selected}
                      onClick={() => {
                        setShape(s.id);
                        setAvatarUrl(null);
                      }}
                      className={
                        selected
                          ? "min-h-9 h-9 md:h-10 rounded-[7px] flex items-center justify-center bg-brand-quiet border-2 border-brand"
                          : "min-h-9 h-9 md:h-10 rounded-[7px] flex items-center justify-center bg-surface-raised border border-surface hover:border-brand/40"
                      }
                    >
                      <BotAvatar shape={s.id} color={color} size="xs" silhouetteOnly />
                    </button>
                  );
                })}
              </div>
            </div>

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
                    className="cowork-input h-9 md:h-10 font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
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
                      className="min-h-9 md:min-h-0 h-9 md:h-7 px-2.5 rounded-full bg-surface-lowered hover:bg-neutral-quiet text-quiet hover:text-normal text-[12px] font-medium transition-colors"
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
                <span className="self-end font-mono text-[11px] leading-4 text-quiet tabular-nums">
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
                        selected ? "bg-brand-quiet" : "bg-surface-raised/60 md:bg-transparent hover:bg-surface-lowered"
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
                      <label htmlFor="studio-model-select" className="text-[13px] font-medium text-normal">
                        모델
                      </label>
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
                        <Select
                          id="studio-model-select"
                          value={useCustomModel ? CUSTOM_MODEL_OPTION : model}
                          onChange={(e) => {
                            if (e.target.value === CUSTOM_MODEL_OPTION) {
                              setUseCustomModel(true);
                              setCustomModel(model);
                            } else {
                              setUseCustomModel(false);
                              setModel(e.target.value);
                            }
                          }}
                          className="flex-1 min-w-0 font-mono text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),12.5px)]"
                        >
                          {modelChoices.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                          <option value={CUSTOM_MODEL_OPTION}>직접 입력...</option>
                        </Select>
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
                      {useCustomModel ? (
                        <input
                          type="text"
                          placeholder="모델 ID 직접 입력"
                          value={customModel}
                          onChange={(e) => setCustomModel(e.target.value)}
                          className="cowork-input h-9 font-mono text-[12.5px]"
                        />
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
                <div
                  role="group"
                  aria-label="추론 강도 선택"
                  className="w-full md:w-[280px] shrink-0 grid grid-cols-4 p-1 rounded-field bg-surface-lowered gap-1"
                >
                  {THINKING_LEVELS.map((level) => (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={thinkingLevel === level}
                      onClick={() => setThinkingLevel(level)}
                      className={
                        thinkingLevel === level
                          ? "h-9 md:h-8 rounded-[5px] text-[12px] font-medium bg-surface text-normal border border-surface"
                          : "h-9 md:h-8 rounded-[5px] text-[12px] font-medium text-quiet hover:text-normal"
                      }
                    >
                      {level}
                    </button>
                  ))}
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
                <div
                  role="group"
                  aria-label="호출 범위 선택"
                  className="w-full md:w-[280px] shrink-0 grid grid-cols-3 p-1 rounded-field bg-surface-lowered gap-1"
                >
                  {INVOKE_SCOPES.map((scope) => (
                    <button
                      key={scope}
                      type="button"
                      aria-pressed={invokeScope === scope}
                      onClick={() => setInvokeScope(scope)}
                      className={
                        invokeScope === scope
                          ? "h-9 md:h-8 rounded-[5px] text-[12px] font-medium bg-surface text-normal border border-surface"
                          : "h-9 md:h-8 rounded-[5px] text-[12px] font-medium text-quiet hover:text-normal"
                      }
                    >
                      {scope}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </>
        ) : (
          /* 탭 3: 연결 */
          <div className="flex flex-col gap-6">
            <section aria-label="기본 연결" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                  기본 연결
                </h2>
                <span className="text-[12px] text-quiet">코어 워크스페이스 기능</span>
              </div>
              <div className="flex flex-col divide-y divide-surface/70">
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-field bg-info-quiet flex items-center justify-center shrink-0">
                      <Icon name="layers" variant="duotone" size={18} className="text-info-on-quiet" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[14px] font-medium text-normal truncate">
                        워크스페이스 지식
                      </span>
                      <span className="text-[12.5px] leading-4 text-quiet truncate">
                        문서 · 온톨로지 검색 및 변경 초안 제안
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

                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-field bg-surface-lowered flex items-center justify-center shrink-0">
                      <Icon name="chat" size={18} className="text-normal" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[14px] font-medium text-normal truncate">팀 피드</span>
                      <span className="text-[12.5px] leading-4 text-quiet truncate">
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

                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-field bg-surface-lowered flex items-center justify-center shrink-0">
                      <Icon name="sparkles" size={18} className="text-normal" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[14px] font-medium text-normal truncate">장기 기억</span>
                      <span className="text-[12.5px] leading-4 text-quiet truncate">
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

            {/* 스킬 */}
            <section aria-label="스킬" className="border-t border-surface pt-6 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                    스킬
                  </h2>
                  <span className="text-[12px] text-quiet tabular-nums">{skills.length}개</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEquipPickerType("skill")}
                  className="cowork-btn-secondary h-8 px-3 text-[12px] shrink-0"
                >
                  <Icon name="plus" size={14} />
                  <span>스킬 연결</span>
                </button>
              </div>

              {skills.length === 0 ? (
                <p className="py-3 text-[13px] text-quiet">연결된 스킬이 없어요.</p>
              ) : (
                <div className="flex flex-col divide-y divide-surface/70">
                  {skills.map((eq) => {
                    const enabled = !disabledEq.includes(eq.canonicalKey);
                    return (
                      <div key={eq.id} className="py-3.5 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-field bg-brand-quiet flex items-center justify-center shrink-0">
                            <Icon name="wand" variant="duotone" size={18} className="text-normal" />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="text-[14px] font-medium text-normal truncate">
                              {eq.title}
                            </span>
                            <span className="text-[12.5px] leading-4 text-quiet truncate">
                              {eq.description || eq.slug}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <CoworkToggle
                            checked={enabled}
                            ariaLabel={`${eq.title} 활성화`}
                            onChange={(next) => toggleEquipment(eq.canonicalKey, next)}
                          />
                          <button
                            type="button"
                            aria-label={`${eq.title} 연결 해제`}
                            onClick={() => unequipMutation.mutate(eq.canonicalKey)}
                            className="w-8 h-8 rounded-selector inline-flex items-center justify-center text-quiet hover:text-danger hover:bg-danger-quiet transition-colors"
                          >
                            <Icon name="close" size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-[12px] leading-4 text-quiet">
                로컬 코딩 전용 스킬은 웹 에이전트에 연결되지 않아요.
              </p>
            </section>

            {/* 외부 MCP */}
            <section aria-label="외부 MCP" className="border-t border-surface pt-6 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                    외부 MCP
                  </h2>
                  <span className="text-[12px] text-quiet tabular-nums">{mcps.length}개</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEquipPickerType("mcp")}
                  className="cowork-btn-secondary h-8 px-3 text-[12px] shrink-0"
                >
                  <Icon name="plus" size={14} />
                  <span>MCP 연결</span>
                </button>
              </div>

              {mcps.length === 0 ? (
                <p className="py-3 text-[13px] text-quiet">연결된 외부 MCP가 없어요.</p>
              ) : (
                <div className="flex flex-col divide-y divide-surface/70">
                  {mcps.map((eq) => {
                    const enabled = !disabledEq.includes(eq.canonicalKey);
                    return (
                      <div key={eq.id} className="py-3.5 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-field bg-info-quiet flex items-center justify-center shrink-0">
                            <Icon name="link" variant="duotone" size={18} className="text-info-on-quiet" />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="text-[14px] font-medium text-normal truncate">
                              {eq.title}
                            </span>
                            <span className="font-mono text-[12px] leading-4 text-quiet truncate">
                              {eq.canonicalKey}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="hidden sm:inline-flex items-center gap-1.5 text-[12px] font-medium text-success-on-quiet whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-success" />
                            연결됨
                          </span>
                          <CoworkToggle
                            checked={enabled}
                            ariaLabel={`${eq.title} 활성화`}
                            onChange={(next) => toggleEquipment(eq.canonicalKey, next)}
                          />
                          <button
                            type="button"
                            aria-label={`${eq.title} 연결 해제`}
                            onClick={() => unequipMutation.mutate(eq.canonicalKey)}
                            className="w-8 h-8 rounded-selector inline-flex items-center justify-center text-quiet hover:text-danger hover:bg-danger-quiet transition-colors"
                          >
                            <Icon name="close" size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-[12px] leading-4 text-quiet">
                승인된 원격 HTTPS · SSE 서버만 연결할 수 있어요.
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

      <EquipCatalogModal
        botId={bot.id}
        itemType={equipPickerType}
        equippedKeys={bot.equipments.map((e) => e.canonicalKey)}
        onClose={() => setEquipPickerType(null)}
      />

      <DestructiveConfirmDialog
        open={deleteOpen}
        title="에이전트를 삭제할까요?"
        summary={
          <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center gap-3">
            <BotAvatar shape={shape} color={color} avatarUrl={avatarUrl} size="s" />
            <div className="flex flex-col min-w-0">
              <span className="text-[14px] font-medium text-normal truncate">{name}</span>
              <span className="font-mono text-[12px] text-quiet truncate">{handle}</span>
            </div>
          </div>
        }
        description="삭제하면 에이전트 설정과 연결된 구성이 함께 제거되며 되돌릴 수 없어요."
        confirmWord="삭제"
        confirmLabel="삭제"
        busy={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
}

function EquipCatalogModal({
  botId,
  itemType,
  equippedKeys,
  onClose,
}: {
  botId: string;
  itemType: AssistantEquipmentType | null;
  equippedKeys: string[];
  onClose: () => void;
}) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const toast = useToast();
  const modalRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = isMobile ? sheetRef.current : modalRef.current;
    if (!dialog) return;
    if (itemType) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [itemType, isMobile]);

  const catalogQuery = useQuery({
    queryKey: coworkQueryKeys.catalogList({ itemType: itemType ?? "skill", compatibleWith: "assistant", size: 50 }),
    queryFn: () =>
      coworkApi.catalog.list({
        itemType: itemType ?? "skill",
        compatibleWith: "assistant",
        size: 50,
      }),
    enabled: Boolean(itemType),
  });

  const equipMutation = useMutation({
    mutationFn: (slug: string) =>
      coworkApi.assistant.equipBot(botId, { itemType: itemType ?? "skill", slug }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBot(botId) });
      toast.show({ title: "연결을 추가했어요.", color: "success" });
      onClose();
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "연결에 실패했어요.",
        color: "danger",
      });
    },
  });

  const items = (catalogQuery.data?.items ?? []).filter(
    (item) => !equippedKeys.includes(item.canonicalKey),
  );
  const title = itemType === "mcp" ? "외부 MCP 연결" : "스킬 연결";

  const body = (
    <div className="flex flex-col">
      <header className="px-0 pt-0 pb-3 flex items-center justify-between gap-4 border-b border-surface">
        <h2 className="text-[17px] font-semibold text-normal">{title}</h2>
        <button
          type="button"
          aria-label="닫기"
          onClick={onClose}
          className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:text-normal inline-flex items-center justify-center"
        >
          <Icon name="close" size={16} />
        </button>
      </header>
      <div className="px-0 pt-3 pb-1 max-h-[380px] overflow-y-auto flex flex-col gap-2">
        {catalogQuery.isLoading ? (
          <div className="py-8 flex justify-center">
            <Spinner label="항목 불러오는 중" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-quiet">
            추가로 연결할 수 있는 항목이 없어요.
          </p>
        ) : (
          items.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={equipMutation.isPending}
              onClick={() => equipMutation.mutate(item.slug)}
              className="w-full text-left px-3.5 py-3 rounded-field bg-surface-raised hover:bg-neutral-quiet/70 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="flex flex-col min-w-0">
                <span className="text-[14px] font-medium text-normal truncate">{item.title}</span>
                <span className="text-[12px] text-quiet truncate">{item.description || item.slug}</span>
              </div>
              <Icon name="plus" size={16} className="text-quiet shrink-0" />
            </button>
          ))
        )}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <BottomSheet id="cowork-equip-sheet" ref={sheetRef} label={title} onClose={onClose}>
        {body}
      </BottomSheet>
    );
  }

  return (
    <ModalDialog id="cowork-equip-modal" ref={modalRef} label={title} onClose={onClose}>
      {body}
    </ModalDialog>
  );
}
