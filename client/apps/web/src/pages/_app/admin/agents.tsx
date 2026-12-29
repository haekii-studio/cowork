import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Spinner, useToast } from "@haekii-studio/ui-react";
import { AdminAgentCreateModal } from "@/features/admin/admin-agent-create-modal";
import { AdminLlmConnectModal } from "@/features/admin/admin-llm-connect-modal";
import {
  AGENT_ENGINE_META,
  resolveAgentExtras,
  type AgentEngine,
} from "@/features/admin";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  AssistantProfileView,
  LlmProviderType,
  LlmProviderView,
} from "@/shared/api/types";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { BotAvatar, resolveBotColorHex } from "@/shared/ui/bot-avatar";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon, type IconName } from "@/shared/ui/icon";

type AgentsPageTab = "agents" | "settings";
type EngineFilter = "all" | "builtin" | "acp";
type AgentSortKey = "name" | "engine" | "model" | "status";
type KeySortKey = "name" | "provider" | "model" | "status";
type SortDir = "asc" | "desc" | "none";

const AGENT_SORT_LABELS: Record<AgentSortKey, string> = {
  name: "에이전트",
  engine: "실행 엔진",
  model: "모델",
  status: "상태",
};

const KEY_SORT_LABELS: Record<KeySortKey, string> = {
  name: "키",
  provider: "서비스",
  model: "기본 모델",
  status: "상태",
};

const AGENT_SORT_CYCLE: readonly AgentSortKey[] = ["name", "engine", "model", "status"];
const KEY_SORT_CYCLE: readonly KeySortKey[] = ["name", "provider", "model", "status"];

const PROVIDER_LABELS: Record<LlmProviderType, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
  openai_compatible: "OpenAI 호환",
};

function providerIcon(type: LlmProviderType, isDefault: boolean): IconName {
  if (isDefault) return "sparkles";
  if (type === "anthropic") return "layers";
  if (type === "google") return "globe";
  return "server";
}

function engineBadgeIcon(engine: AgentEngine): IconName {
  if (engine === "claude_code") return "code";
  if (engine === "codex") return "server";
  if (engine === "custom_acp") return "link";
  return "sparkles";
}

export const Route = createFileRoute("/_app/admin/agents")({
  validateSearch: (search: Record<string, unknown>): { tab?: AgentsPageTab } => ({
    tab: search.tab === "settings" ? "settings" : undefined,
  }),
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.assistantBots,
        queryFn: () => coworkApi.assistant.listBots(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.llmProviders,
        queryFn: () => coworkApi.llmProviders.list(),
      }),
    ]),
  component: AdminAgentsPage,
});

interface AgentRow {
  bot: AssistantProfileView;
  handle: string;
  engine: AgentEngine;
  engineLabel: string;
  model: string;
  thinkingLevel: string;
  statusLabel: string;
  statusRank: number;
  order: number;
}

/**
 * 4-B / 4-BM / 4-B0 / 4-B0M / 5 / 5-M.
 * 관리자 · 에이전트 통합 2탭 페이지 (에이전트 | 설정).
 */
function AdminAgentsPage() {
  const { tab: searchTab } = Route.useSearch();
  const activeTab: AgentsPageTab = searchTab === "settings" ? "settings" : "agents";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [searchText, setSearchText] = useState("");
  const debouncedSearch = useDebouncedValue(searchText, 120);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [engineFilter, setEngineFilter] = useState<EngineFilter>("all");
  const [agentSortKey, setAgentSortKey] = useState<AgentSortKey | "">("status");
  const [agentSortDir, setAgentSortDir] = useState<SortDir>("asc");
  const [keySortKey, setKeySortKey] = useState<KeySortKey | "">("status");
  const [keySortDir, setKeySortDir] = useState<SortDir>("asc");
  const [createBotOpen, setCreateBotOpen] = useState(false);
  const [connectKeyOpen, setConnectKeyOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteBotTarget, setDeleteBotTarget] = useState<AgentRow | null>(null);
  const [deleteKeyTarget, setDeleteKeyTarget] = useState<LlmProviderView | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  const botsQuery = useQuery({
    queryKey: coworkQueryKeys.assistantBots,
    queryFn: () => coworkApi.assistant.listBots(),
  });
  const providersQuery = useQuery({
    queryKey: coworkQueryKeys.llmProviders,
    queryFn: () => coworkApi.llmProviders.list(),
  });

  useEffect(() => {
    if (!openMenuId) return;
    const onWindowClick = () => setOpenMenuId(null);
    window.addEventListener("click", onWindowClick);
    return () => window.removeEventListener("click", onWindowClick);
  }, [openMenuId]);

  const switchTab = (next: AgentsPageTab) => {
    setOpenMenuId(null);
    void navigate({
      to: "/admin/agents",
      search: next === "settings" ? { tab: "settings" } : {},
      replace: true,
    });
  };

  const orgBots = useMemo(
    () => (botsQuery.data ?? []).filter((b) => b.scope === "org"),
    [botsQuery.data],
  );
  const providers = useMemo(() => providersQuery.data ?? [], [providersQuery.data]);

  const agentRows = useMemo<AgentRow[]>(() => {
    return orgBots.map((bot, idx) => {
      const extras = resolveAgentExtras(bot);
      const engineMeta = AGENT_ENGINE_META[extras.engine];
      const model =
        bot.preferredModel ||
        bot.activeLlm.model ||
        providers.find((p) => p.isDefault)?.defaultModel ||
        "기본 모델 미지정";
      const isAcp = extras.engine !== "builtin";
      const acpConnected = isAcp && Boolean(extras.acpEndpoint.trim());
      const statusLabel = isAcp ? (acpConnected ? "연결됨" : "대기") : "활성";
      const statusRank = statusLabel === "활성" ? 1 : statusLabel === "연결됨" ? 2 : 3;
      return {
        bot,
        handle: extras.handle,
        engine: extras.engine,
        engineLabel: engineMeta.label,
        model,
        thinkingLevel: extras.thinkingLevel,
        statusLabel,
        statusRank,
        order: idx,
      };
    });
  }, [orgBots, providers]);

  const visibleAgents = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const filtered = agentRows.filter((row) => {
      if (engineFilter === "builtin" && row.engine !== "builtin") return false;
      if (engineFilter === "acp" && row.engine === "builtin") return false;
      if (!q) return true;
      return `${row.bot.name} ${row.handle} ${row.engineLabel} ${row.model}`
        .toLowerCase()
        .includes(q);
    });
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (agentSortDir === "none" || !agentSortKey) return a.order - b.order;
      let cmp: number;
      if (agentSortKey === "name") cmp = a.bot.name.localeCompare(b.bot.name, "ko");
      else if (agentSortKey === "engine") cmp = a.engineLabel.localeCompare(b.engineLabel, "ko");
      else if (agentSortKey === "model") cmp = a.model.localeCompare(b.model, "ko");
      else cmp = a.statusRank - b.statusRank;
      return agentSortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [agentRows, debouncedSearch, engineFilter, agentSortKey, agentSortDir]);

  const visibleProviders = useMemo(() => {
    const list = providers.map((p, idx) => ({ p, order: idx }));
    list.sort((a, b) => {
      if (keySortDir === "none" || !keySortKey) return a.order - b.order;
      let cmp: number;
      if (keySortKey === "name") cmp = a.p.name.localeCompare(b.p.name, "ko");
      else if (keySortKey === "provider")
        cmp = PROVIDER_LABELS[a.p.providerType].localeCompare(
          PROVIDER_LABELS[b.p.providerType],
          "ko",
        );
      else if (keySortKey === "model") cmp = a.p.defaultModel.localeCompare(b.p.defaultModel, "ko");
      else {
        const rank = (x: LlmProviderView) => (!x.enabled ? 3 : x.isDefault ? 1 : 2);
        cmp = rank(a.p) - rank(b.p);
      }
      return keySortDir === "asc" ? cmp : -cmp;
    });
    return list.map((x) => x.p);
  }, [providers, keySortKey, keySortDir]);

  const deleteBotMutation = useMutation({
    mutationFn: (botId: string) => coworkApi.assistant.deleteBot(botId),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms }),
      ]);
      setDeleteBotTarget(null);
      toast.show({ title: "에이전트를 삭제했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const updateKeyMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { isDefault?: boolean; enabled?: boolean } }) =>
      coworkApi.llmProviders.update(id, payload),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
      ]);
      toast.show({ title: "AI 키 상태를 바꿨어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "상태 변경에 실패했어요.",
        color: "danger",
      });
    },
  });

  const deleteKeyMutation = useMutation({
    mutationFn: (id: string) => coworkApi.llmProviders.remove(id),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.llmProviders }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
      ]);
      setDeleteKeyTarget(null);
      toast.show({ title: "AI 키를 삭제했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const cycleAgentSort = (key: AgentSortKey) => {
    if (agentSortKey !== key) {
      setAgentSortKey(key);
      setAgentSortDir("asc");
    } else if (agentSortDir === "asc") {
      setAgentSortDir("desc");
    } else if (agentSortDir === "desc") {
      setAgentSortKey("");
      setAgentSortDir("none");
    } else {
      setAgentSortKey(key);
      setAgentSortDir("asc");
    }
  };

  const cycleKeySort = (key: KeySortKey) => {
    if (keySortKey !== key) {
      setKeySortKey(key);
      setKeySortDir("asc");
    } else if (keySortDir === "asc") {
      setKeySortDir("desc");
    } else if (keySortDir === "desc") {
      setKeySortKey("");
      setKeySortDir("none");
    } else {
      setKeySortKey(key);
      setKeySortDir("asc");
    }
  };

  const isAgentsEmpty = activeTab === "agents" && !botsQuery.isLoading && orgBots.length === 0;
  const mobileShowSearch =
    activeTab === "agents" && !isAgentsEmpty && (mobileSearchOpen || Boolean(searchText.trim()));

  const renderSortIcon = (active: boolean, dir: SortDir) =>
    active ? (
      <span className="inline-flex items-center justify-center w-3.5 h-3.5 text-normal" aria-hidden="true">
        <Icon name={dir === "asc" ? "chevron-up" : "chevron-down"} size={13} />
      </span>
    ) : (
      <span
        className="inline-flex flex-col items-center justify-center w-3.5 h-3.5 opacity-45"
        aria-hidden="true"
      >
        <span className="-mb-[3px] inline-flex">
          <Icon name="chevron-up" size={10} />
        </span>
        <span className="-mt-[3px] inline-flex">
          <Icon name="chevron-down" size={10} />
        </span>
      </span>
    );

  const renderTabs = (mobile = false) => (
    <div
      role="tablist"
      aria-label="에이전트 페이지 탭"
      className={
        mobile
          ? "h-10 shrink-0 px-5 border-b border-surface grid grid-cols-2 bg-surface"
          : "-mt-1 h-[40px] border-b border-surface flex items-center gap-6 shrink-0"
      }
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "agents"}
        onClick={() => switchTab("agents")}
        className={`h-full inline-flex items-center ${mobile ? "justify-center" : ""} gap-1.5 border-b-2 text-[13px] font-medium transition-colors ${
          activeTab === "agents"
            ? "border-brand text-normal"
            : "border-transparent text-quiet hover:text-normal"
        }`}
      >
        <Icon
          name="bot"
          variant={activeTab === "agents" ? "duotone" : "linear"}
          size={mobile ? 15 : 16}
          className={activeTab === "agents" ? "text-normal" : "text-quiet"}
        />
        <span>에이전트</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "settings"}
        onClick={() => switchTab("settings")}
        className={`h-full inline-flex items-center ${mobile ? "justify-center" : ""} gap-1.5 border-b-2 text-[13px] font-medium transition-colors ${
          activeTab === "settings"
            ? "border-brand text-normal"
            : "border-transparent text-quiet hover:text-normal"
        }`}
      >
        <Icon
          name="settings"
          variant={activeTab === "settings" ? "duotone" : "linear"}
          size={mobile ? 15 : 16}
          className={activeTab === "settings" ? "text-normal" : "text-quiet"}
        />
        <span>설정</span>
      </button>
    </div>
  );

  return (
    <div className="cowork-v2-page">
      {/* 모바일 플로팅 헤더 */}
      <header className="cowork-mobile-bar md:hidden">
        <div className="cowork-mobile-bar-left">
          <Link
            to="/admin"
            aria-label="설정 목록으로 돌아가기"
            className="cowork-liquid-glass-btn shrink-0"
          >
            <Icon name="arrow-left" size={18} />
          </Link>
          <h1 className="text-[18px] leading-6 tracking-[-0.025em] font-semibold text-normal pl-0.5 truncate">
            에이전트
          </h1>
        </div>
        {!isAgentsEmpty ? (
          <div className="cowork-mobile-bar-right">
            {activeTab === "agents" ? (
              <>
                {!mobileShowSearch ? (
                  <button
                    type="button"
                    aria-label="에이전트 검색"
                    onClick={() => {
                      setMobileSearchOpen(true);
                      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 0);
                    }}
                    className="cowork-liquid-glass-btn shrink-0"
                  >
                    <Icon name="search" size={17} />
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="새 에이전트"
                  onClick={() => setCreateBotOpen(true)}
                  className="cowork-liquid-primary-pill w-9 h-9 px-0 shrink-0"
                >
                  <Icon name="plus" size={17} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  aria-label="연결 상태 새로고침"
                  onClick={() => void providersQuery.refetch()}
                  className="cowork-liquid-glass-btn shrink-0"
                >
                  <Icon name="refresh" size={16} />
                </button>
                <button
                  type="button"
                  aria-label="AI 키 연결"
                  onClick={() => setConnectKeyOpen(true)}
                  className="cowork-liquid-primary-pill w-9 h-9 px-0 shrink-0"
                >
                  <Icon name="plus" size={17} />
                </button>
              </>
            )}
          </div>
        ) : null}
      </header>

      {/* 데스크톱 콘텐츠 래퍼 */}
      <div className="hidden md:flex flex-1 flex-col gap-5 px-10 pt-9 pb-14">
        <header className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.025em] text-normal">
              에이전트
            </h1>
            <p className="text-[13.5px] leading-5 text-quiet break-keep">
              {activeTab === "agents"
                ? orgBots.length > 0
                  ? `워크스페이스에서 함께 일하는 에이전트 ${orgBots.length}개를 관리해요.`
                  : "워크스페이스에서 함께 일하는 에이전트를 만들고 관리해요."
                : "에이전트가 함께 쓰는 AI 키와 기본 모델을 관리해요."}
            </p>
          </div>
          {activeTab === "agents" ? (
            isAgentsEmpty ? null : (
              <button
                type="button"
                onClick={() => setCreateBotOpen(true)}
                className="cowork-liquid-primary-pill shrink-0"
              >
                <Icon name="plus" size={15} />
                <span>새 에이전트</span>
              </button>
            )
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="연결 상태 새로고침"
                onClick={() => void providersQuery.refetch()}
                className="cowork-liquid-glass-btn shrink-0"
              >
                <Icon name="refresh" size={16} />
              </button>
              <button
                type="button"
                onClick={() => setConnectKeyOpen(true)}
                className="cowork-liquid-primary-pill shrink-0"
              >
                <Icon name="plus" size={15} />
                <span>키 연결</span>
              </button>
            </div>
          )}
        </header>

        {renderTabs(false)}

        {activeTab === "agents" ? (
          botsQuery.isLoading ? (
            <div className="py-16 flex justify-center">
              <Spinner label="에이전트 불러오는 중" />
            </div>
          ) : isAgentsEmpty ? (
            <div className="pt-8">
              <CoworkEmptyState
                kind="empty"
                title="아직 만든 에이전트가 없어요"
                description={
                  <>
                    팀의 문서 안내나 반복 요약을 도와줄
                    <br />
                    첫 에이전트를 만들어 보세요.
                  </>
                }
                actions={
                  <button
                    type="button"
                    onClick={() => setCreateBotOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-field bg-brand text-brand-on-loud hover:opacity-90 text-[13px] font-medium transition-opacity"
                  >
                    <Icon name="plus" size={15} />
                    <span>첫 에이전트 만들기</span>
                  </button>
                }
              />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 shrink-0">
                <label className="relative w-[220px] shrink-0">
                  <span className="inline-flex items-center justify-center w-4 h-4 text-quiet absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    <Icon name="search" size={16} />
                  </span>
                  <input
                    type="search"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="검색"
                    aria-label="에이전트 검색"
                    className="cowork-input h-9 pl-9 pr-8 text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13.5px)]"
                  />
                  {searchText ? (
                    <button
                      type="button"
                      aria-label="검색어 지우기"
                      onClick={() => setSearchText("")}
                      className="w-6 h-6 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal absolute right-1.5 top-1/2 -translate-y-1/2"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  ) : null}
                </label>

                <div role="group" aria-label="실행 엔진 필터" className="inline-flex items-center gap-1 shrink-0">
                  {(
                    [
                      { id: "all", label: "전체" },
                      { id: "builtin", label: "기본" },
                      { id: "acp", label: "외부" },
                    ] as const
                  ).map((opt) => {
                    const active = engineFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setEngineFilter(opt.id)}
                        className={
                          active
                            ? "h-8 px-3 rounded-full bg-neutral-quiet text-normal text-[12px] font-medium transition-colors"
                            : "h-8 px-3 rounded-full text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active text-[12px] font-medium transition-colors"
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="min-w-0">
                <table className="cowork-table" data-layout="fixed" aria-label="에이전트 목록">
                  <thead>
                    <tr>
                      {(
                        [
                          { key: "name", width: "w-[34%]" },
                          { key: "engine", width: "w-[23%]" },
                          { key: "model", width: "w-[22%]" },
                          { key: "status", width: "w-[11%]" },
                        ] as const
                      ).map((col) => {
                        const active = agentSortKey === col.key && agentSortDir !== "none";
                        return (
                          <th
                            key={col.key}
                            scope="col"
                            aria-sort={
                              active
                                ? agentSortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                            className={col.width}
                          >
                            <button
                              type="button"
                              onClick={() => cycleAgentSort(col.key)}
                              className={
                                active
                                  ? "inline-flex items-center gap-1 text-normal font-semibold hover:opacity-80"
                                  : "inline-flex items-center gap-1 text-quiet hover:text-normal"
                              }
                            >
                              <span>{AGENT_SORT_LABELS[col.key]}</span>
                              {renderSortIcon(active, agentSortDir)}
                            </button>
                          </th>
                        );
                      })}
                      <th scope="col" className="w-[10%] text-right">
                        <span className="sr-only">동작</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleAgents.map((row) => {
                      const hex = resolveBotColorHex(row.bot.avatarColor);
                      return (
                        <tr
                          key={row.bot.id}
                          className="cursor-pointer"
                          onClick={() =>
                            void navigate({
                              to: "/admin/agents/$botId",
                              params: { botId: row.bot.publicId ?? row.bot.id },
                            })
                          }
                        >
                          <td>
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                                style={{ backgroundColor: `${hex}1a` }}
                              >
                                <BotAvatar
                                  shape={row.bot.avatarShape}
                                  color={row.bot.avatarColor}
                                  avatarUrl={row.bot.avatarUrl}
                                  size="xs"
                                />
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="text-[14px] leading-5 font-medium text-normal truncate">
                                  {row.bot.name}
                                </span>
                                <span className="text-[12px] leading-4 text-quiet truncate">
                                  {row.handle}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            {row.engine === "builtin" ? (
                              <span className="inline-flex items-center gap-1 text-[12px] font-medium text-quiet whitespace-nowrap">
                                <Icon name="sparkles" size={13} />
                                {row.engineLabel}
                              </span>
                            ) : row.engine === "claude_code" ? (
                              <span className="inline-flex items-center gap-1 text-[11px] leading-4 font-medium px-2 py-0.5 rounded-selector bg-info-quiet text-info-on-quiet whitespace-nowrap">
                                <Icon name={engineBadgeIcon(row.engine)} size={11} />
                                {row.engineLabel}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] leading-4 font-medium px-2 py-0.5 rounded-selector bg-surface-lowered text-normal whitespace-nowrap">
                                <Icon name={engineBadgeIcon(row.engine)} size={11} />
                                {row.engineLabel}
                              </span>
                            )}
                          </td>
                          <td>
                            <div className="flex flex-col min-w-0">
                              <span className="text-[12px] leading-4 text-normal truncate">
                                {row.model}
                              </span>
                              <span className="text-[11px] leading-4 text-quiet">
                                추론 {row.thinkingLevel}
                              </span>
                            </div>
                          </td>
                          <td>
                            {row.statusLabel === "대기" ? (
                              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-quiet whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-current opacity-55" />
                                대기
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-success-on-quiet whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-success" />
                                {row.statusLabel}
                              </span>
                            )}
                          </td>
                          <td
                            className="text-right relative !overflow-visible"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              aria-label={`${row.bot.name} 메뉴`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuId((prev) =>
                                  prev === `bot-${row.bot.id}` ? null : `bot-${row.bot.id}`,
                                );
                              }}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-selector text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active transition-colors"
                            >
                              <Icon name="menu-dots-vertical" variant="solid" size={17} />
                            </button>
                            {openMenuId === `bot-${row.bot.id}` ? (
                              <div
                                role="menu"
                                className="cowork-menu-popover absolute right-3.5 top-12 z-30"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="cowork-menu-item"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void navigate({
                                      to: "/admin/agents/$botId",
                                      params: { botId: row.bot.publicId ?? row.bot.id },
                                    });
                                  }}
                                >
                                  상세 설정
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-danger=""
                                  className="cowork-menu-item"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setDeleteBotTarget(row);
                                  }}
                                >
                                  삭제
                                </button>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {visibleAgents.length === 0 ? (
                  <div className="pt-4">
                    <CoworkEmptyState
                      kind="search"
                      layout="compact"
                      title={
                        searchText.trim()
                          ? `'${searchText.trim()}'에 맞는 에이전트가 없어요`
                          : "조건에 맞는 에이전트가 없어요"
                      }
                      description="검색어나 실행 엔진 필터를 바꿔 다시 찾아보세요."
                      actions={
                        <button
                          type="button"
                          onClick={() => {
                            setSearchText("");
                            setEngineFilter("all");
                          }}
                          className="cowork-btn-secondary h-9 px-3.5 text-[13px]"
                        >
                          <Icon name="refresh" size={14} />
                          <span>검색 · 필터 초기화</span>
                        </button>
                      }
                    />
                  </div>
                ) : null}
              </div>
            </>
          )
        ) : (
          /* 탭 2: 설정 (AI 키 · 기본 모델) */
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between pt-1">
              <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                AI 키 · 기본 모델
              </h2>
              <span className="text-[12px] font-medium text-quiet tabular-nums">
                연결된 키 {providers.length}개
              </span>
            </div>

            {providersQuery.isLoading ? (
              <div className="py-12 flex justify-center">
                <Spinner label="AI 키 목록 불러오는 중" />
              </div>
            ) : providers.length === 0 ? (
              <CoworkEmptyState
                kind="empty"
                title="아직 연결한 AI 키가 없어요"
                description="OpenAI, Anthropic, Google Gemini 키를 연결하면 모든 에이전트가 바로 동작해요."
                actions={
                  <button
                    type="button"
                    onClick={() => setConnectKeyOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-field bg-brand text-brand-on-loud hover:opacity-90 text-[13px] font-medium transition-opacity"
                  >
                    <Icon name="plus" size={15} />
                    <span>첫 AI 키 연결</span>
                  </button>
                }
              />
            ) : (
              <div className="min-w-0">
                <table className="cowork-table" data-layout="fixed" aria-label="연결된 AI 키 목록">
                  <thead>
                    <tr>
                      {(
                        [
                          { key: "name", width: "w-[38%]" },
                          { key: "provider", width: "w-[18%]" },
                          { key: "model", width: "w-[25%]" },
                          { key: "status", width: "w-[11%]" },
                        ] as const
                      ).map((col) => {
                        const active = keySortKey === col.key && keySortDir !== "none";
                        return (
                          <th
                            key={col.key}
                            scope="col"
                            aria-sort={
                              active
                                ? keySortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                            className={col.width}
                          >
                            <button
                              type="button"
                              onClick={() => cycleKeySort(col.key)}
                              className={
                                active
                                  ? "inline-flex items-center gap-1 text-normal font-semibold hover:opacity-80"
                                  : "inline-flex items-center gap-1 text-quiet hover:text-normal"
                              }
                            >
                              <span>{KEY_SORT_LABELS[col.key]}</span>
                              {renderSortIcon(active, keySortDir)}
                            </button>
                          </th>
                        );
                      })}
                      <th scope="col" className="w-[8%] text-right">
                        <span className="sr-only">동작</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleProviders.map((prov) => (
                      <tr key={prov.id}>
                        <td>
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-field flex items-center justify-center shrink-0 ${
                                prov.isDefault ? "bg-brand-quiet text-normal" : "bg-surface-lowered text-normal"
                              }`}
                            >
                              <Icon
                                name={providerIcon(prov.providerType, prov.isDefault)}
                                variant={prov.isDefault ? "duotone" : "linear"}
                                size={18}
                              />
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span className="text-[14px] leading-5 font-medium text-normal truncate">
                                {prov.name}
                              </span>
                              <span className="font-mono text-[12px] leading-4 text-quiet truncate">
                                {prov.apiKeyHint}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="text-[12px] font-medium text-quiet whitespace-nowrap">
                          {PROVIDER_LABELS[prov.providerType]}
                        </td>
                        <td
                          className="text-[12px] leading-4 text-normal whitespace-nowrap truncate"
                          title={prov.defaultModel}
                        >
                          {prov.defaultModel}
                        </td>
                        <td>
                          {!prov.enabled ? (
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-quiet whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-current opacity-55" />
                              꺼짐
                            </span>
                          ) : prov.isDefault ? (
                            <span className="inline-flex text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-brand-quiet text-normal font-medium whitespace-nowrap">
                              기본
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-success-on-quiet whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-success" />
                              활성
                            </span>
                          )}
                        </td>
                        <td className="text-right relative !overflow-visible">
                          <button
                            type="button"
                            aria-label={`${prov.name} 설정 동작`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId((prev) =>
                                prev === `key-${prov.id}` ? null : `key-${prov.id}`,
                              );
                            }}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-selector text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active transition-colors"
                          >
                            <Icon name="menu-dots-vertical" variant="solid" size={17} />
                          </button>
                          {openMenuId === `key-${prov.id}` ? (
                            <div
                              role="menu"
                              className="cowork-menu-popover absolute right-3.5 top-12 z-30"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!prov.isDefault && prov.enabled ? (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="cowork-menu-item"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    updateKeyMutation.mutate({
                                      id: prov.id,
                                      payload: { isDefault: true },
                                    });
                                  }}
                                >
                                  기본 키로 지정
                                </button>
                              ) : null}
                              <button
                                type="button"
                                role="menuitem"
                                className="cowork-menu-item"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  updateKeyMutation.mutate({
                                    id: prov.id,
                                    payload: {
                                      enabled: !prov.enabled,
                                      isDefault: prov.enabled ? false : undefined,
                                    },
                                  });
                                }}
                              >
                                {prov.enabled ? "비활성화" : "활성화"}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                data-danger=""
                                className="cowork-menu-item"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setDeleteKeyTarget(prov);
                                }}
                              >
                                삭제
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 모바일 콘텐츠 래퍼 */}
      <div className="flex md:hidden flex-1 flex-col mt-[56px] pb-10">
        {renderTabs(true)}

        {activeTab === "agents" ? (
          botsQuery.isLoading ? (
            <div className="py-12 flex justify-center">
              <Spinner label="에이전트 불러오는 중" />
            </div>
          ) : isAgentsEmpty ? (
            <div className="flex-1 flex flex-col items-center justify-center px-3 py-10">
              <CoworkEmptyState
                kind="empty"
                size="m"
                title="아직 만든 에이전트가 없어요"
                description={
                  <>
                    팀의 문서 안내나 반복 요약을 도와줄
                    <br />
                    첫 에이전트를 만들어 보세요.
                  </>
                }
                actions={
                  <button
                    type="button"
                    onClick={() => setCreateBotOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-field bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity cursor-pointer"
                  >
                    <Icon name="plus" size={15} />
                    <span>첫 에이전트 만들기</span>
                  </button>
                }
              />
            </div>
          ) : (
            <>
              <div className="px-5 pt-2 pb-2 border-b border-surface/70 flex flex-col gap-2">
                {mobileShowSearch ? (
                  <label className="relative w-full">
                    <span className="inline-flex items-center justify-center w-4 h-4 text-quiet absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                      <Icon name="search" size={16} />
                    </span>
                    <input
                      ref={mobileSearchInputRef}
                      type="search"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="검색"
                      aria-label="에이전트 검색"
                      className="cowork-input h-10 pl-9 pr-9 text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13.5px)]"
                    />
                    <button
                      type="button"
                      aria-label="검색어 지우기"
                      onClick={() => {
                        setSearchText("");
                        setMobileSearchOpen(false);
                      }}
                      className="w-8 h-8 rounded-selector inline-flex items-center justify-center text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active transition-colors cursor-pointer absolute right-1.5 top-1/2 -translate-y-1/2"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </label>
                ) : null}

                <div className="flex items-center justify-between gap-2">
                  <div role="group" aria-label="실행 엔진 필터" className="flex items-center gap-1">
                    {(
                      [
                        { id: "all", label: "전체" },
                        { id: "builtin", label: "기본" },
                        { id: "acp", label: "외부" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={engineFilter === opt.id}
                        onClick={() => setEngineFilter(opt.id)}
                        className={
                          engineFilter === opt.id
                            ? "min-h-9 h-9 px-3 rounded-full bg-surface-selected text-normal text-[12px] font-medium transition-colors cursor-pointer"
                            : "min-h-9 h-9 px-3 rounded-full text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active text-[12px] font-medium transition-colors cursor-pointer"
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!agentSortKey || agentSortDir === "none") {
                        setAgentSortKey("status");
                        setAgentSortDir("asc");
                      } else if (agentSortDir === "asc") {
                        setAgentSortDir("desc");
                      } else {
                        const next =
                          (AGENT_SORT_CYCLE.indexOf(agentSortKey) + 1) % AGENT_SORT_CYCLE.length;
                        setAgentSortKey(AGENT_SORT_CYCLE[next]!);
                        setAgentSortDir("asc");
                      }
                    }}
                    className="inline-flex items-center gap-1 min-h-9 h-9 px-3 rounded-selector bg-brand-quiet hover:opacity-85 active:opacity-75 text-normal text-[12px] font-medium transition-opacity cursor-pointer shrink-0"
                  >
                    <span>{agentSortKey ? AGENT_SORT_LABELS[agentSortKey] : "기본"}</span>
                    {agentSortKey && agentSortDir !== "none" ? (
                      <Icon
                        name={agentSortDir === "asc" ? "chevron-up" : "chevron-down"}
                        size={12}
                      />
                    ) : null}
                  </button>
                </div>
              </div>

              <ul aria-label="에이전트 목록" className="flex-1 flex flex-col pt-1">
                {visibleAgents.map((row, idx) => {
                  const hex = resolveBotColorHex(row.bot.avatarColor);
                  return (
                    <li key={row.bot.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          void navigate({
                            to: "/admin/agents/$botId",
                            params: { botId: row.bot.publicId ?? row.bot.id },
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void navigate({
                              to: "/admin/agents/$botId",
                              params: { botId: row.bot.publicId ?? row.bot.id },
                            });
                          }
                        }}
                        className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${hex}1a` }}
                          >
                            <BotAvatar
                              shape={row.bot.avatarShape}
                              color={row.bot.avatarColor}
                              avatarUrl={row.bot.avatarUrl}
                              size="xs"
                            />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[14px] leading-5 font-medium text-normal truncate">
                                {row.bot.name}
                              </span>
                              <span className="text-[11.5px] text-quiet truncate">
                                {row.handle}
                              </span>
                            </div>
                            <span className="text-[12px] leading-4 text-quiet truncate">
                              {row.engineLabel} · {row.model}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              row.statusLabel === "대기" ? "bg-current opacity-55" : "bg-success"
                            }`}
                          />
                          <Icon name="chevron-right" size={16} className="text-quiet" />
                        </div>
                      </div>
                      {idx < visibleAgents.length - 1 ? (
                        <div className="ml-[72px] mr-5 h-px bg-surface-border/70" />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </>
          )
        ) : (
          /* 모바일 탭 2: 설정 */
          <>
            <div className="px-5 pt-2 pb-2 border-b border-surface/70 flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-quiet tabular-nums">
                연결된 키 {providers.length}개
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!keySortKey || keySortDir === "none") {
                    setKeySortKey("status");
                    setKeySortDir("asc");
                  } else if (keySortDir === "asc") {
                    setKeySortDir("desc");
                  } else {
                    const next = (KEY_SORT_CYCLE.indexOf(keySortKey) + 1) % KEY_SORT_CYCLE.length;
                    setKeySortKey(KEY_SORT_CYCLE[next]!);
                    setKeySortDir("asc");
                  }
                }}
                className="inline-flex items-center gap-1 min-h-9 h-9 px-3 rounded-selector bg-brand-quiet hover:opacity-85 active:opacity-75 text-normal text-[12px] font-medium transition-opacity cursor-pointer shrink-0"
              >
                <span>{keySortKey ? KEY_SORT_LABELS[keySortKey] : "기본"}</span>
                {keySortKey && keySortDir !== "none" ? (
                  <Icon
                    name={keySortDir === "asc" ? "chevron-up" : "chevron-down"}
                    size={12}
                  />
                ) : null}
              </button>
            </div>

            {providers.length === 0 ? (
              <div className="px-3 pt-10">
                <CoworkEmptyState
                  kind="empty"
                  size="m"
                  title="아직 연결한 AI 키가 없어요"
                  description="AI 키를 연결하면 모든 에이전트가 바로 동작해요."
                  actions={
                    <button
                      type="button"
                      onClick={() => setConnectKeyOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-field bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13px] font-medium transition-opacity cursor-pointer"
                    >
                      <Icon name="plus" size={15} />
                      <span>첫 AI 키 연결</span>
                    </button>
                  }
                />
              </div>
            ) : (
              <ul aria-label="연결된 AI 키 목록" className="flex-1 flex flex-col pt-1">
                {visibleProviders.map((prov, idx) => (
                  <li key={prov.id}>
                    <div className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className={`w-10 h-10 rounded-field flex items-center justify-center shrink-0 ${
                            prov.isDefault ? "bg-brand-quiet text-normal" : "bg-surface-lowered text-normal"
                          }`}
                        >
                          <Icon
                            name={providerIcon(prov.providerType, prov.isDefault)}
                            variant={prov.isDefault ? "duotone" : "linear"}
                            size={19}
                          />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[14px] leading-5 font-medium text-normal truncate">
                              {prov.name}
                            </span>
                            {prov.isDefault ? (
                              <span className="text-[11px] leading-4 px-1.5 py-0.5 rounded-selector bg-brand-quiet text-normal shrink-0">
                                기본
                              </span>
                            ) : (
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  prov.enabled ? "bg-success" : "bg-current opacity-55"
                                }`}
                              />
                            )}
                          </div>
                          <span className="text-[12px] leading-4 text-quiet truncate">
                            {PROVIDER_LABELS[prov.providerType]} · {prov.defaultModel}
                          </span>
                          <span className="font-mono text-[11.5px] leading-4 text-quiet mt-0.5 truncate">
                            {prov.apiKeyHint}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`${prov.name} 삭제`}
                        onClick={() => setDeleteKeyTarget(prov)}
                        className="w-9 h-9 rounded-selector flex items-center justify-center text-quiet hover:text-danger shrink-0"
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                    {idx < visibleProviders.length - 1 ? (
                      <div className="ml-[72px] mr-5 h-px bg-surface-border/70" />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <AdminAgentCreateModal
        open={createBotOpen}
        onCreated={(botId) => {
          setCreateBotOpen(false);
          void navigate({ to: "/admin/agents/$botId", params: { botId } });
        }}
        onClose={() => setCreateBotOpen(false)}
      />

      <AdminLlmConnectModal open={connectKeyOpen} onClose={() => setConnectKeyOpen(false)} />

      <DestructiveConfirmDialog
        open={Boolean(deleteBotTarget)}
        title="에이전트를 삭제할까요?"
        summary={
          deleteBotTarget ? (
            <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center gap-3">
              <BotAvatar
                shape={deleteBotTarget.bot.avatarShape}
                color={deleteBotTarget.bot.avatarColor}
                size="s"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-[14px] font-medium text-normal truncate">
                  {deleteBotTarget.bot.name}
                </span>
                <span className="text-[12px] text-quiet truncate">
                  {deleteBotTarget.handle}
                </span>
              </div>
            </div>
          ) : null
        }
        description="삭제하면 에이전트 설정과 연결된 구성뿐 아니라 모든 멤버와의 1:1 다이렉트 메시지(대화 기록·첨부·방 기억·예약 작업)도 함께 영구 삭제되며 되돌릴 수 없어요."
        confirmWord="삭제"
        confirmLabel="삭제"
        busy={deleteBotMutation.isPending}
        onConfirm={() => {
          if (deleteBotTarget) deleteBotMutation.mutate(deleteBotTarget.bot.id);
        }}
        onClose={() => setDeleteBotTarget(null)}
      />

      <DestructiveConfirmDialog
        open={Boolean(deleteKeyTarget)}
        title="AI 키를 삭제할까요?"
        summary={
          deleteKeyTarget ? (
            <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0">
                <span className="text-[14px] font-medium text-normal truncate">
                  {deleteKeyTarget.name}
                </span>
                <span className="font-mono text-[12px] text-quiet truncate">
                  {deleteKeyTarget.apiKeyHint}
                </span>
              </div>
              <span className="text-[11px] px-2 py-0.5 rounded-selector bg-surface border border-surface text-quiet shrink-0">
                {deleteKeyTarget.defaultModel}
              </span>
            </div>
          ) : null
        }
        description="저장된 암호화 API 키를 즉시 삭제해요. 이 키를 쓰던 에이전트는 기본 키로 전환돼요."
        confirmWord="삭제"
        confirmLabel="삭제"
        busy={deleteKeyMutation.isPending}
        onConfirm={() => {
          if (deleteKeyTarget) deleteKeyMutation.mutate(deleteKeyTarget.id);
        }}
        onClose={() => setDeleteKeyTarget(null)}
      />
    </div>
  );
}
