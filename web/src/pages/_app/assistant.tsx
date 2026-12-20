import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  ChatMessage,
  ChatThread,
  Drawer,
  Skeleton,
  Tooltip,
  WorkLog,
  type WorkLogItemData,
  useToast,
} from "@haekii-studio/ui-react";
import { ApprovalCard } from "@/features/assistant/approval-card";
import { AssistantComposerBar } from "@/features/assistant/assistant-composer-bar";
import { AssistantContextPanel } from "@/features/assistant/assistant-context-panel";
import { ChatMarkdown } from "@/features/assistant/chat-markdown";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AssistantApprovalView,
  AssistantMessageView,
  AssistantProfileView,
  AssistantThreadSummaryView,
  AssistantToolCallRecord,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { Icon } from "@/shared/ui/icon";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";
import { SplitResizer } from "@/shared/ui/layout/split-resizer";

const INSPECTOR_WIDTH_KEY = "den:assistant:inspector-width";
const DEFAULT_INSPECTOR_WIDTH = 340;
const MIN_INSPECTOR_WIDTH = 280;
const MAX_INSPECTOR_WIDTH = 560;

function readInspectorWidth(): number {
  const raw = Number.parseInt(localStorage.getItem(INSPECTOR_WIDTH_KEY) ?? "", 10);
  if (!Number.isFinite(raw)) return DEFAULT_INSPECTOR_WIDTH;
  return Math.min(MAX_INSPECTOR_WIDTH, Math.max(MIN_INSPECTOR_WIDTH, raw));
}

export const Route = createFileRoute("/_app/assistant")({
  validateSearch: (search: Record<string, unknown>): { botId?: string } =>
    typeof search.botId === "string" ? { botId: search.botId } : {},
  loaderDeps: ({ search }) => ({ botId: search.botId }),
  loader: async ({ context, deps }) => {
    const bots = await prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.assistantBots,
      queryFn: () => denApi.assistant.listBots(),
    });
    if (!bots || bots.length === 0) return;
    const activeBot =
      (deps.botId ? bots.find((b) => b.id === deps.botId) : undefined) ??
      bots.find((b) => b.isDefault) ??
      bots[0];
    if (!activeBot) return;
    const [, threads] = await Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.assistantBotMemories(activeBot.id),
        queryFn: () => denApi.assistant.listBotMemories(activeBot.id),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.assistantThreadsByBot(activeBot.id),
        queryFn: () => denApi.assistant.listThreads(activeBot.id),
      }),
    ]);
    const firstThreadId = threads?.[0]?.id;
    if (firstThreadId) {
      await prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.assistantThread(firstThreadId),
        queryFn: () => denApi.assistant.getThread(firstThreadId),
      });
    }
  },
  component: AssistantPage,
});

const STARTER_PROMPTS = [
  "회사 지식에 등록된 제품과 핵심 정책을 요약해 줘",
  "마켓스토어에서 바로 쓸 수 있는 스킬과 도구를 찾아 줘",
  "내 업무 선호(요약 표와 체크리스트 위주)를 내 기억에 저장해 줘",
];

function formatClockTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatThreadTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  return d.toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
}

function mapToolCallsToWorkLog(
  calls: readonly AssistantToolCallRecord[],
  inProgress: boolean,
): {
  status: "done" | "running" | "warning" | "danger";
  items: WorkLogItemData[];
} {
  let hasDanger = false;
  let hasWarning = false;
  let hasRunning = false;

  const items: WorkLogItemData[] = calls.map((call) => {
    const running = inProgress && !call.resultPreview && call.status === "ok";
    const status: WorkLogItemData["status"] = running
      ? "running"
      : call.status === "error"
        ? "danger"
        : call.status === "approval_required"
          ? "warning"
          : "done";

    if (status === "danger") hasDanger = true;
    else if (status === "warning") hasWarning = true;
    else if (status === "running") hasRunning = true;

    const meta = running
      ? "확인 중"
      : call.status === "approval_required"
        ? "확인 대기"
        : call.status === "error"
          ? "오류"
          : call.source === "mcp"
            ? "외부 도구"
            : "회사 지식";

    return {
      id: call.callId,
      label: call.toolName,
      status,
      meta,
      detail: call.resultPreview || undefined,
    };
  });

  const status = hasRunning
    ? "running"
    : hasDanger
      ? "danger"
      : hasWarning
        ? "warning"
        : "done";

  return { status, items };
}

function AssistantPage() {
  const { botId: searchBotId } = Route.useSearch();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { sidebarToggle } = usePageChrome();
  const router = useRouter();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isAdmin = isAdminRole(user.role);

  const [selectedBotId, setSelectedBotId] = useState<string | null>(searchBotId ?? null);
  const [botSwitcherOpen, setBotSwitcherOpen] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [pendingDeleteThread, setPendingDeleteThread] = useState<AssistantThreadSummaryView | null>(
    null,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState<number>(readInspectorWidth);
  const [resizingInspector, setResizingInspector] = useState(false);
  const [chatScrolled, setChatScrolled] = useState(false);
  const [composerText, setComposerText] = useState("");

  const [streaming, setStreaming] = useState(false);
  const [streamedText, setStreamedText] = useState("");
  const [streamUserMessage, setStreamUserMessage] = useState<AssistantMessageView | null>(null);
  const [streamToolCalls, setStreamToolCalls] = useState<AssistantToolCallRecord[]>([]);
  const [streamApprovals, setStreamApprovals] = useState<AssistantApprovalView[]>([]);
  const [streamError, setStreamError] = useState<{ message: string; prompt: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const historyWrapRef = useRef<HTMLDivElement>(null);
  const botSwitcherRef = useRef<HTMLDivElement>(null);
  const mobileInspectorRef = useRef<HTMLDialogElement>(null);
  const threadsDrawerRef = useRef<HTMLDialogElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);

  const botsQuery = useQuery({
    queryKey: denQueryKeys.assistantBots,
    queryFn: () => denApi.assistant.listBots(),
  });

  const bots = useMemo(() => botsQuery.data ?? [], [botsQuery.data]);
  const personalBot = useMemo(
    () => bots.find((b) => b.scope !== "org" && b.isDefault) ?? bots.find((b) => b.scope !== "org"),
    [bots],
  );
  const orgBots = useMemo(() => bots.filter((b) => b.scope === "org"), [bots]);

  const activeBot: AssistantProfileView | undefined = useMemo(() => {
    const requestedId = selectedBotId ?? searchBotId ?? null;
    if (requestedId) {
      const found = bots.find((b) => b.id === requestedId);
      if (found) return found;
    }
    return bots.find((b) => b.isDefault) ?? bots[0];
  }, [bots, selectedBotId, searchBotId]);

  const activeBotId = activeBot?.id;

  const memoriesQuery = useQuery({
    queryKey: denQueryKeys.assistantBotMemories(activeBotId ?? "none"),
    queryFn: () => denApi.assistant.listBotMemories(activeBotId!),
    enabled: Boolean(activeBotId),
  });
  const threadsQuery = useQuery({
    queryKey: denQueryKeys.assistantThreadsByBot(activeBotId),
    queryFn: () => denApi.assistant.listThreads(activeBotId),
    enabled: Boolean(activeBotId),
  });

  const threads = useMemo(() => threadsQuery.data ?? [], [threadsQuery.data]);
  const activeThreadId = selectedThreadId ?? threads[0]?.id ?? null;

  const threadDetailQuery = useQuery({
    queryKey: denQueryKeys.assistantThread(activeThreadId ?? "none"),
    queryFn: () => denApi.assistant.getThread(activeThreadId!),
    enabled: Boolean(activeThreadId),
  });

  // 사용자가 직접 위로 스크롤해 이전 대화를 읽고 있을 때는 강제로 아래로 끌어내리지 않는다.
  // 동시에 상단 헤더 뒤에 메시지가 지나갈 때만 플로팅 글래스 효과를 활성화한다.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const syncScroll = () => {
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      isNearBottomRef.current = distance <= 96;
      setChatScrolled(el.scrollTop > 4);
    };
    syncScroll();
    el.addEventListener("scroll", syncScroll, { passive: true });
    return () => el.removeEventListener("scroll", syncScroll);
  }, [activeThreadId]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
    setChatScrolled(el.scrollTop > 4);
  }, [threadDetailQuery.data?.messages.length, streamedText, streamToolCalls.length, streaming]);

  useEffect(() => {
    if (!historyOpen && !botSwitcherOpen) return;
    const openedAt = performance.now();
    const onPointerDown = (event: PointerEvent) => {
      if (historyWrapRef.current && !historyWrapRef.current.contains(event.target as Node)) {
        setHistoryOpen(false);
      }
      if (botSwitcherRef.current && !botSwitcherRef.current.contains(event.target as Node)) {
        setBotSwitcherOpen(false);
      }
    };
    const onScroll = (event: Event) => {
      if (performance.now() - openedAt < 120) return;
      const target = event.target;
      if (target instanceof Node) {
        if (historyWrapRef.current?.contains(target) || botSwitcherRef.current?.contains(target)) {
          return;
        }
      }
      setHistoryOpen(false);
      setBotSwitcherOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setHistoryOpen(false);
        setBotSwitcherOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  }, [historyOpen, botSwitcherOpen]);

  const createThreadMutation = useMutation({
    mutationFn: () => denApi.assistant.createThread({ profileId: activeBotId }),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThreads });
      setSelectedThreadId(created.id);
      setHistoryOpen(false);
      threadsDrawerRef.current?.close();
    },
    onError: (err) => {
      toast.show({
        title: "대화 생성 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const deleteThreadMutation = useMutation({
    mutationFn: (threadId: string) => denApi.assistant.deleteThread(threadId),
    onSuccess: async (_, deletedId) => {
      await queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThreads });
      if (activeThreadId === deletedId) {
        setSelectedThreadId(null);
      }
      toast.show({ title: "대화를 삭제했습니다.", color: "neutral" });
    },
  });

  const decideApprovalMutation = useMutation({
    mutationFn: ({
      approvalId,
      decision,
    }: {
      approvalId: string;
      decision: "approve" | "reject";
    }) => denApi.assistant.decideApproval(approvalId, { decision }),
    onSuccess: async (updated) => {
      setStreamApprovals((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      if (activeThreadId) {
        await queryClient.invalidateQueries({
          queryKey: denQueryKeys.assistantThread(activeThreadId),
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThreads }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
      toast.show({
        title:
          updated.status === "executed"
            ? "승인된 작업을 실행했습니다."
            : updated.status === "rejected"
              ? "작업 요청을 거절했습니다."
              : "작업 실행에 실패했습니다.",
        description: updated.resultSummary ?? undefined,
        color:
          updated.status === "executed"
            ? "success"
            : updated.status === "rejected"
              ? "neutral"
              : "danger",
      });
    },
    onError: (err) => {
      toast.show({
        title: "승인 처리 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: "클립보드에 복사했습니다.", color: "neutral" });
    } catch {
      toast.show({ title: "복사할 수 없습니다.", color: "warning" });
    }
  };

  const handleBack = () => {
    const historyState = router.history.location.state as { __TSR_index?: number } | undefined;
    const tsrIndex = typeof historyState?.__TSR_index === "number" ? historyState.__TSR_index : 0;
    if (tsrIndex > 0) {
      router.history.back();
      return;
    }
    // 피드(/)는 현재 /assistant로 리다이렉트되므로, 이전 히스토리가 없으면 지식 허브로 이동합니다.
    void navigate({ to: "/ontology" });
  };

  const handleToggleHistory = () => {
    if (window.innerWidth <= 767) {
      threadsDrawerRef.current?.showModal();
    } else {
      setHistoryOpen((prev) => !prev);
    }
  };

  const handleToggleInspector = () => {
    setHistoryOpen(false);
    if (window.innerWidth <= 1180) {
      mobileInspectorRef.current?.showModal();
    } else {
      setShowInspector((prev) => !prev);
    }
  };

  const handleInspectorResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = inspectorWidth;
    setResizingInspector(true);

    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.min(
        MAX_INSPECTOR_WIDTH,
        Math.max(MIN_INSPECTOR_WIDTH, startWidth + (startX - moveEvent.clientX)),
      );
      setInspectorWidth(next);
    };

    const onUp = (upEvent: PointerEvent) => {
      const finalWidth = Math.min(
        MAX_INSPECTOR_WIDTH,
        Math.max(MIN_INSPECTOR_WIDTH, startWidth + (startX - upEvent.clientX)),
      );
      setInspectorWidth(finalWidth);
      localStorage.setItem(INSPECTOR_WIDTH_KEY, String(finalWidth));
      setResizingInspector(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleSend = async (rawContent: string) => {
    const content = rawContent.trim();
    if (!content || streaming) return;

    let targetThreadId = activeThreadId;
    if (!targetThreadId) {
      try {
        const created = await denApi.assistant.createThread({ profileId: activeBotId });
        await queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThreads });
        setSelectedThreadId(created.id);
        targetThreadId = created.id;
      } catch (err) {
        toast.show({
          title: "새 대화 생성 실패",
          description: err instanceof ProblemDetailsError ? err.message : undefined,
          color: "danger",
        });
        return;
      }
    }

    setComposerText("");
    setStreamError(null);
    isNearBottomRef.current = true;
    setStreaming(true);
    setStreamedText("");
    setStreamUserMessage({
      id: "optimistic-user-message",
      seq: 999999,
      role: "user",
      content,
      toolCalls: [],
      modelUsed: null,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      createdAt: new Date().toISOString(),
    });
    setStreamToolCalls([]);
    setStreamApprovals([]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await denApi.assistant.streamMessage(
        targetThreadId,
        content,
        {
          onUserMessage: (msg) => setStreamUserMessage(msg),
          onTextDelta: (delta) => setStreamedText((prev) => prev + delta),
          onToolCall: (call) =>
            setStreamToolCalls((prev) => [...prev.filter((c) => c.callId !== call.callId), call]),
          onToolResult: (result) =>
            setStreamToolCalls((prev) => {
              const exists = prev.some((c) => c.callId === result.callId);
              if (!exists) return [...prev, result];
              return prev.map((c) => (c.callId === result.callId ? result : c));
            }),
          onApprovalRequired: (approval) => setStreamApprovals((prev) => [...prev, approval]),
          onDone: (payload) => {
            if (payload.mcpWarnings.length > 0) {
              toast.show({
                title: "일부 외부 도구를 연결하지 못했습니다",
                description: payload.mcpWarnings
                  .map((w) => `${w.canonicalKey}: ${w.reason}`)
                  .join(" / "),
                color: "warning",
              });
            }
          },
          onError: (message) => {
            setStreamError({ message, prompt: content });
            toast.show({
              title: "응답 생성 오류",
              description: message,
              color: "danger",
            });
          },
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        const message =
          err instanceof ProblemDetailsError
            ? err.message
            : err instanceof Error
              ? err.message
              : "네트워크 오류가 발생했습니다.";
        setStreamError({ message, prompt: content });
        toast.show({
          title: "메시지 전송 실패",
          description: message,
          color: "danger",
        });
      }
    } finally {
      abortRef.current = null;
      // 서버에서 최종 저장된 메시지를 먼저 갱신한 뒤 임시 스트림 버블을 치워 깜박임을 막는다.
      await Promise.all([
        queryClient.refetchQueries({ queryKey: denQueryKeys.assistantThread(targetThreadId) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThreads }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantBots }),
        activeBotId
          ? queryClient.invalidateQueries({
              queryKey: denQueryKeys.assistantBotMemories(activeBotId),
            })
          : Promise.resolve(),
        activeBotId
          ? queryClient.invalidateQueries({
              queryKey: denQueryKeys.assistantBotStats(activeBotId),
            })
          : Promise.resolve(),
      ]);
      setStreaming(false);
      setStreamedText("");
      setStreamUserMessage(null);
      setStreamToolCalls([]);
      setStreamApprovals([]);
    }
  };

  const profile = activeBot;
  const messages = threadDetailQuery.data?.messages ?? [];
  const approvals = threadDetailQuery.data?.approvals ?? [];
  const isEmpty = messages.length === 0 && !streaming;
  const equippedCount = profile?.equipments.length ?? 0;
  const companionName = profile?.name?.trim() || "Den 비서";

  const handleSelectBot = (bot: AssistantProfileView) => {
    setSelectedBotId(bot.id);
    setSelectedThreadId(null);
    setBotSwitcherOpen(false);
  };

  const renderThreadListItems = () => (
    <div className="den-chat-thread-list">
      {threadsQuery.isLoading ? (
        <div className="den-stack-xs" style={{ padding: "var(--hkui-sys-space-xs)" }}>
          <Skeleton shape="text" width="100%" height="34px" />
          <Skeleton shape="text" width="100%" height="34px" />
          <Skeleton shape="text" width="84%" height="34px" />
        </div>
      ) : threads.length === 0 ? (
        <p className="den-chat-rail-empty">
          질문을 보내면 첫 1:1 대화가 자동으로 시작됩니다.
        </p>
      ) : (
        threads.map((thread) => {
          const active = thread.id === activeThreadId;
          return (
            <div
              key={thread.id}
              className="den-chat-thread-row"
              data-active={active ? "" : undefined}
            >
              <button
                type="button"
                className="den-chat-thread-btn"
                onClick={() => {
                  setSelectedThreadId(thread.id);
                  setHistoryOpen(false);
                  threadsDrawerRef.current?.close();
                }}
              >
                <span className="den-chat-thread-title">{thread.title}</span>
                <span className="den-chat-thread-sub">
                  <span>{formatThreadTime(thread.lastMessageAt)}</span>
                  {thread.pendingApprovalCount > 0 ? (
                    <Badge color="warning" variant="filled" size="xs" shape="pill">
                      승인 {thread.pendingApprovalCount}
                    </Badge>
                  ) : null}
                </span>
              </button>
              <button
                type="button"
                className="den-chat-thread-del"
                aria-label={`${thread.title} 삭제`}
                onClick={() => {
                  setHistoryOpen(false);
                  threadsDrawerRef.current?.close();
                  setPendingDeleteThread(thread);
                }}
              >
                <Icon name="trash" size={13} />
              </button>
            </div>
          );
        })
      )}
    </div>
  );

  const streamingLog = mapToolCallsToWorkLog(streamToolCalls, true);

  const workspaceStyle = showInspector
    ? ({ "--den-inspector-width": `${inspectorWidth}px` } as CSSProperties)
    : undefined;

  return (
    <div
      className="den-chat-workspace"
      style={workspaceStyle}
      data-inspector-open={showInspector ? "" : undefined}
      data-dragging={resizingInspector ? "" : undefined}
    >
      <div className="den-chat-stage" data-scrolled={chatScrolled ? "" : undefined}>
        <h1 className="den-sr-only">{companionName} — 1:1 개인 AI 비서</h1>
        <header className="den-chat-topbar">
          {/* 좌측: 데스크톱(사이드바 + 대화 기록 팝오버) · 모바일(뒤로가기 + 대화 기록 드로어) */}
          <div className="den-chat-topbar-left">
            <span className="den-desktop-only">{sidebarToggle}</span>

            <button
              type="button"
              className="den-chat-mobile-only den-chat-icon-btn"
              aria-label="이전 페이지로 돌아가기"
              onClick={handleBack}
            >
              <Icon name="arrow-left" size={18} />
            </button>

            <div ref={historyWrapRef} className="den-chat-history-anchor">
              <Tooltip content="이전 대화 기록">
                <button
                  type="button"
                  className="den-chat-icon-btn"
                  data-open={historyOpen ? "" : undefined}
                  aria-label="대화 기록 열기"
                  aria-expanded={historyOpen}
                  onClick={handleToggleHistory}
                >
                  <Icon name="history" size={17} />
                </button>
              </Tooltip>

              {historyOpen ? (
                <div
                  className="den-chat-history-popover"
                  role="dialog"
                  aria-label="이전 대화 기록"
                >
                  <div className="den-chat-history-head">
                    <span className="den-chat-history-title">
                      대화 기록 ({threads.length})
                    </span>
                    <Button
                      variant="plain"
                      size="xs"
                      start={<Icon name="edit" size={13} />}
                      disabled={createThreadMutation.isPending}
                      onClick={() => createThreadMutation.mutate()}
                    >
                      새 대화
                    </Button>
                  </div>
                  {renderThreadListItems()}
                </div>
              ) : null}
            </div>
          </div>

          {/* 중앙 고정: 봇 캐릭터 + 봇 전환 스위처 팝오버 */}
          <div ref={botSwitcherRef} className="den-chat-topbar-center den-bot-switcher-anchor">
            <button
              type="button"
              className="den-companion-pill"
              aria-label={`${companionName} 전환 및 봇 목록 열기`}
              aria-expanded={botSwitcherOpen}
              onClick={() => {
                setHistoryOpen(false);
                setBotSwitcherOpen((prev) => !prev);
              }}
            >
              <span className="den-companion-avatar-wrap" data-streaming={streaming ? "" : undefined}>
                <BotAvatar
                  shape={profile?.avatarShape}
                  color={profile?.avatarColor}
                  avatarUrl={profile?.avatarUrl}
                  size="xs"
                  mood={streaming ? "thinking" : "idle"}
                />
                <span className="den-companion-status-dot" aria-hidden="true" />
              </span>
              <span className="den-companion-meta">
                <span className="den-companion-name">{companionName}</span>
                <span className="den-companion-sub">
                  {streaming
                    ? "응답하는 중…"
                    : profile?.scope === "org"
                      ? `조직 봇 · 도구 ${equippedCount}`
                      : equippedCount > 0
                        ? `1:1 비서 · 도구 ${equippedCount}`
                        : "1:1 개인 비서"}
                </span>
              </span>
              {orgBots.length > 0 ? <Icon name="chevron-down" size={13} /> : null}
            </button>

            {botSwitcherOpen ? (
              <div className="den-bot-switcher-popover" role="dialog" aria-label="비서 메뉴">
                {personalBot ? (
                  <div className="den-bot-switcher-group">
                    <div className="den-bot-switcher-label">내 개인 비서</div>
                    <button
                      key={personalBot.id}
                      type="button"
                      className="den-bot-switcher-row"
                      data-active={personalBot.id === activeBotId ? "" : undefined}
                      onClick={() => handleSelectBot(personalBot)}
                    >
                      <BotAvatar
                        shape={personalBot.avatarShape}
                        color={personalBot.avatarColor}
                        avatarUrl={personalBot.avatarUrl}
                        size="xs"
                      />
                      <span className="den-bot-switcher-meta">
                        <span className="den-bot-switcher-name">{personalBot.name}</span>
                        {personalBot.description ? (
                          <span className="den-bot-switcher-desc">{personalBot.description}</span>
                        ) : null}
                      </span>
                      {personalBot.id === activeBotId ? <Icon name="check" size={14} /> : null}
                    </button>
                  </div>
                ) : null}

                {orgBots.length > 0 ? (
                  <div className="den-bot-switcher-group">
                    <div className="den-bot-switcher-label">조직 공용 봇</div>
                    {orgBots.map((bot) => (
                      <button
                        key={bot.id}
                        type="button"
                        className="den-bot-switcher-row"
                        data-active={bot.id === activeBotId ? "" : undefined}
                        onClick={() => handleSelectBot(bot)}
                      >
                        <BotAvatar
                          shape={bot.avatarShape}
                          color={bot.avatarColor}
                          avatarUrl={bot.avatarUrl}
                          size="xs"
                        />
                        <span className="den-bot-switcher-meta">
                          <span className="den-bot-switcher-name">{bot.name}</span>
                          {bot.description ? (
                            <span className="den-bot-switcher-desc">{bot.description}</span>
                          ) : null}
                        </span>
                        {bot.id === activeBotId ? <Icon name="check" size={14} /> : null}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="den-bot-switcher-foot">
                  <Link
                    to="/account/bot"
                    className="den-bot-switcher-studio-link"
                    onClick={() => setBotSwitcherOpen(false)}
                  >
                    <Icon name="wand" size={14} />
                    <span>내 봇 외형 · 지침 · 비용 설정</span>
                    <Icon name="arrow-right" size={13} />
                  </Link>
                </div>
              </div>
            ) : null}
          </div>

          {/* 우측: 새 대화 + 비서 정보/설정 */}
          <div className="den-chat-topbar-right">
            <Tooltip content="새 대화">
              <button
                type="button"
                className="den-chat-icon-btn"
                aria-label="새 대화 시작"
                disabled={createThreadMutation.isPending}
                onClick={() => createThreadMutation.mutate()}
              >
                <Icon name="edit" size={16} />
              </button>
            </Tooltip>
            <Tooltip content="도구 · 내 기억 · 비서 설정">
              <button
                type="button"
                className="den-chat-icon-btn"
                data-open={showInspector ? "" : undefined}
                aria-label="비서 정보 및 설정 열기"
                aria-pressed={showInspector}
                onClick={handleToggleInspector}
              >
                <Icon name="sliders" size={16} />
                {equippedCount > 0 ? (
                  <span className="den-chat-mobile-dot" aria-hidden="true" />
                ) : null}
              </button>
            </Tooltip>
          </div>
        </header>

        <ChatThread
          label="1:1 개인 비서 대화"
          size="m"
          empty={isEmpty}
          viewportRef={viewportRef}
          header={
            profile && !profile.activeLlm.configured ? (
              <Callout color="warning" variant="filled-outlined" size="xs">
                <strong>연결된 AI 모델이 아직 설정되지 않았습니다.</strong>{" "}
                {isAdmin ? (
                  <Link to="/admin/llm" style={{ textDecoration: "underline", fontWeight: 600 }}>
                    AI 모델 설정 열기 →
                  </Link>
                ) : (
                  "관리자에게 AI 모델 등록을 요청해 주세요."
                )}
              </Callout>
            ) : undefined
          }
          emptyContent={
            <div className="den-chat-empty-hero">
              <div className="den-companion-hero-avatar">
                <BotAvatar
                  shape={profile?.avatarShape}
                  color={profile?.avatarColor}
                  avatarUrl={profile?.avatarUrl}
                  name={companionName}
                  size="l"
                  mood="happy"
                />
              </div>
              <h2 className="den-chat-empty-title">
                {companionName}에게 무엇을 맡길까요?
              </h2>
              <p className="den-chat-empty-sub">
                {profile?.description ||
                  "회사 지식과 연결된 도구를 직접 확인하고, 봇의 기억을 바탕으로 응답합니다."}
              </p>
              <div className="den-chat-starters">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="den-chat-starter-pill"
                    onClick={() => void handleSend(prompt)}
                  >
                    <Icon name="sparkles" size={13} />
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          }
          composer={
            <AssistantComposerBar
              profile={profile}
              isAdmin={isAdmin}
              value={composerText}
              streaming={streaming}
              onChange={setComposerText}
              onSubmit={(text) => void handleSend(text)}
              onStop={handleStopStreaming}
              onNewThread={() => createThreadMutation.mutate()}
              onToggleContext={handleToggleInspector}
            />
          }
        >
          {messages.map((msg, index) => {
            const prev = index > 0 ? messages[index - 1] : null;
            const grouped = prev?.role === msg.role;
            const msgApprovals = approvals.filter((a) => a.messageId === msg.id);

            if (msg.role === "user") {
              return (
                <ChatMessage
                  key={msg.id}
                  sender="user"
                  grouped={grouped}
                  className="den-chat-user-msg"
                  actions={
                    <Tooltip content="복사">
                      <Button
                        variant="plain"
                        size="xs"
                        aria-label="메시지 복사"
                        onClick={() => void handleCopy(msg.content)}
                      >
                        <Icon name="copy" size={13} />
                      </Button>
                    </Tooltip>
                  }
                >
                  <p style={{ whiteSpace: "pre-wrap" }}>{msg.content}</p>
                </ChatMessage>
              );
            }

            const workLog =
              msg.toolCalls.length > 0 ? mapToolCallsToWorkLog(msg.toolCalls, false) : null;

            return (
              <ChatMessage
                key={msg.id}
                sender="assistant"
                grouped={grouped}
                header={
                  workLog ? (
                    <WorkLog
                      summary={`자료 ${msg.toolCalls.length}건 확인 · ${formatClockTime(msg.createdAt)}`}
                      status={workLog.status}
                      items={workLog.items}
                    />
                  ) : undefined
                }
                footer={
                  msgApprovals.length > 0 || msg.modelUsed ? (
                    <>
                      {msgApprovals.map((approval) => (
                        <ApprovalCard
                          key={approval.id}
                          approval={approval}
                          busy={decideApprovalMutation.isPending}
                          onDecide={(approvalId, decision) =>
                            decideApprovalMutation.mutate({ approvalId, decision })
                          }
                        />
                      ))}
                      <div className="den-chat-msg-meta">
                        <span>{formatClockTime(msg.createdAt)}</span>
                        {msg.modelUsed ? <span className="den-mono">{msg.modelUsed}</span> : null}
                        {msg.inputTokens + msg.outputTokens > 0 ? (
                          <span className="den-mono">
                            {(msg.inputTokens + msg.outputTokens).toLocaleString()} tok
                            {msg.estimatedCostUsd > 0
                              ? ` · $${msg.estimatedCostUsd < 0.01 ? msg.estimatedCostUsd.toFixed(4) : msg.estimatedCostUsd.toFixed(2)}`
                              : ""}
                          </span>
                        ) : null}
                      </div>
                    </>
                  ) : undefined
                }
                actions={
                  <Tooltip content="응답 복사">
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label="응답 복사"
                      onClick={() => void handleCopy(msg.content)}
                    >
                      <Icon name="copy" size={13} />
                    </Button>
                  </Tooltip>
                }
              >
                <ChatMarkdown content={msg.content} />
              </ChatMessage>
            );
          })}

          {approvals
            .filter((a) => !a.messageId)
            .map((approval) => (
              <ApprovalCard
                key={approval.id}
                approval={approval}
                busy={decideApprovalMutation.isPending}
                onDecide={(approvalId, decision) =>
                  decideApprovalMutation.mutate({ approvalId, decision })
                }
              />
            ))}

          {streaming && streamUserMessage ? (
            <ChatMessage sender="user" className="den-chat-user-msg">
              <p style={{ whiteSpace: "pre-wrap" }}>{streamUserMessage.content}</p>
            </ChatMessage>
          ) : null}

          {streaming ? (
            <ChatMessage
              sender="assistant"
              header={
                streamToolCalls.length > 0 ? (
                  <WorkLog
                    summary={`자료 확인 중 (${streamToolCalls.length}건)…`}
                    status={streamingLog.status}
                    items={streamingLog.items}
                    defaultOpen
                  />
                ) : undefined
              }
              footer={
                streamApprovals.length > 0 ? (
                  <>
                    {streamApprovals.map((approval) => (
                      <ApprovalCard
                        key={approval.id}
                        approval={approval}
                        busy={decideApprovalMutation.isPending}
                        onDecide={(approvalId, decision) =>
                          decideApprovalMutation.mutate({ approvalId, decision })
                        }
                      />
                    ))}
                  </>
                ) : undefined
              }
            >
              {streamedText ? (
                <ChatMarkdown content={streamedText} />
              ) : (
                <div className="den-thinking-line" role="status" aria-live="polite">
                  <span className="den-thinking-dot" />
                  <span>생각하는 중…</span>
                </div>
              )}
            </ChatMessage>
          ) : null}

          {!streaming && streamError ? (
            <Callout color="danger" variant="filled-outlined" size="s" role="alert">
              <div className="den-chat-error-row">
                <span>{streamError.message}</span>
                <div className="den-row" style={{ gap: "var(--hkui-sys-space-2xs)" }}>
                  <Button
                    type="button"
                    size="xs"
                    variant="outlined"
                    onClick={() => setStreamError(null)}
                  >
                    닫기
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    color="danger"
                    variant="accent"
                    start={<Icon name="refresh" size={13} />}
                    onClick={() => void handleSend(streamError.prompt)}
                  >
                    다시 시도
                  </Button>
                </div>
              </div>
            </Callout>
          ) : null}
        </ChatThread>
      </div>

      {showInspector && profile ? (
        <aside className="den-chat-inspector den-chat-inspector-desktop" aria-label="비서 정보 패널">
          <SplitResizer
            label="비서 패널 너비 조절"
            active={resizingInspector}
            edge="start"
            onResizeStart={handleInspectorResizeStart}
          />
          <div className="den-chat-inspector-head">
            <span>{companionName} · 비서 정보</span>
            <Button
              variant="plain"
              size="xs"
              aria-label="패널 닫기"
              onClick={() => setShowInspector(false)}
            >
              <Icon name="close" size={14} />
            </Button>
          </div>
          <div className="den-chat-inspector-scroll">
            <AssistantContextPanel profile={profile} memories={memoriesQuery.data ?? []} />
          </div>
        </aside>
      ) : null}

      <Drawer
        id="den-assistant-threads-drawer"
        ref={threadsDrawerRef}
        placement="start"
        label="대화 기록"
      >
        <div className="den-drawer-body">
          <div className="den-row-between">
            <strong>대화 기록</strong>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => threadsDrawerRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          <Button
            variant="outlined"
            size="s"
            start={<Icon name="edit" size={14} />}
            disabled={createThreadMutation.isPending}
            onClick={() => createThreadMutation.mutate()}
            style={{ width: "100%" }}
          >
            새 대화 시작
          </Button>
          {renderThreadListItems()}
        </div>
      </Drawer>

      <Drawer
        id="den-assistant-context-drawer"
        ref={mobileInspectorRef}
        placement="end"
        label="도구 · 내 기억 · 비서 설정"
      >
        <div className="den-drawer-body">
          <div className="den-row-between">
            <strong>{companionName} · 비서 정보</strong>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => mobileInspectorRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {profile ? (
            <AssistantContextPanel profile={profile} memories={memoriesQuery.data ?? []} />
          ) : null}
        </div>
      </Drawer>

      <ConfirmAlertDialog
        id="delete-assistant-thread-dialog"
        open={pendingDeleteThread !== null}
        title="대화를 삭제할까요?"
        description={
          pendingDeleteThread ? (
            <>
              <strong>{pendingDeleteThread.title}</strong> 대화의 메시지와 승인 이력이 영구적으로
              삭제됩니다.
            </>
          ) : null
        }
        confirmLabel="대화 삭제"
        loading={deleteThreadMutation.isPending}
        onCancel={() => setPendingDeleteThread(null)}
        onConfirm={() => {
          if (!pendingDeleteThread) return;
          const targetId = pendingDeleteThread.id;
          deleteThreadMutation.mutate(targetId, {
            onSettled: () => setPendingDeleteThread(null),
          });
        }}
      />
    </div>
  );
}
