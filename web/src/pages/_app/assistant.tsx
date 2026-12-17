import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Card,
  Drawer,
  Skeleton,
  Spinner,
  Textarea,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { ApprovalCard } from "@/features/assistant/approval-card";
import { AssistantContextPanel } from "@/features/assistant/assistant-context-panel";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AssistantApprovalView,
  AssistantMessageView,
  AssistantToolCallRecord,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/assistant")({
  component: AssistantPage,
});

const STARTER_PROMPTS = [
  "회사 레이어 1 온톨로지에 등록된 제품과 핵심 정책을 요약해 줘",
  "마켓스토어에서 바로 활용할 수 있는 스킬과 승인 MCP 목록을 찾아 줘",
  "내 업무 선호(코드 리뷰는 체크리스트 표로 정리)를 개인 기억에 저장해 줘",
];

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AssistantPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { avatarStyle } = useDenTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isAdmin = isAdminRole(user.role);

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [showContextPanel, setShowContextPanel] = useState(true);
  const [composerText, setComposerText] = useState("");

  const [streaming, setStreaming] = useState(false);
  const [streamedText, setStreamedText] = useState("");
  const [streamUserMessage, setStreamUserMessage] = useState<AssistantMessageView | null>(null);
  const [streamToolCalls, setStreamToolCalls] = useState<AssistantToolCallRecord[]>([]);
  const [streamApprovals, setStreamApprovals] = useState<AssistantApprovalView[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const mobileDrawerRef = useRef<HTMLDialogElement>(null);
  const threadsDrawerRef = useRef<HTMLDialogElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const profileQuery = useQuery({
    queryKey: denQueryKeys.assistantProfile,
    queryFn: () => denApi.assistant.getProfile(),
  });
  const memoriesQuery = useQuery({
    queryKey: denQueryKeys.assistantMemories,
    queryFn: () => denApi.assistant.listMemories(),
  });
  const threadsQuery = useQuery({
    queryKey: denQueryKeys.assistantThreads,
    queryFn: () => denApi.assistant.listThreads(),
  });

  const threads = useMemo(() => threadsQuery.data ?? [], [threadsQuery.data]);
  const activeThreadId = selectedThreadId ?? threads[0]?.id ?? null;

  const threadDetailQuery = useQuery({
    queryKey: denQueryKeys.assistantThread(activeThreadId ?? "none"),
    queryFn: () => denApi.assistant.getThread(activeThreadId!),
    enabled: Boolean(activeThreadId),
  });

  const userAvatarSrc = useMemo(
    () => avatarPresetDataUri({ style: avatarStyle, seed: user.email }),
    [avatarStyle, user.email],
  );
  const assistantAvatarSrc = useMemo(
    () => avatarPresetDataUri({ style: "pastel", seed: `assistant:${user.email}` }),
    [user.email],
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [threadDetailQuery.data?.messages.length, streamedText, streamToolCalls.length]);

  const createThreadMutation = useMutation({
    mutationFn: () => denApi.assistant.createThread(),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThreads });
      setSelectedThreadId(created.id);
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

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleSend = async (overrideText?: string) => {
    const content = (overrideText ?? composerText).trim();
    if (!content || streaming) return;

    let targetThreadId = activeThreadId;
    if (!targetThreadId) {
      try {
        const created = await denApi.assistant.createThread();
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
    setStreaming(true);
    setStreamedText("");
    setStreamUserMessage({
      id: "optimistic-user-message",
      seq: 999999,
      role: "user",
      content,
      toolCalls: [],
      modelUsed: null,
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
          onApprovalRequired: (approval) =>
            setStreamApprovals((prev) => [...prev, approval]),
          onDone: (payload) => {
            if (payload.mcpWarnings.length > 0) {
              toast.show({
                title: "일부 원격 MCP 연결 제외",
                description: payload.mcpWarnings
                  .map((w) => `${w.canonicalKey}: ${w.reason}`)
                  .join(" / "),
                color: "warning",
              });
            }
          },
          onError: (message) => {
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
        toast.show({
          title: "메시지 전송 실패",
          description:
            err instanceof ProblemDetailsError
              ? err.message
              : err instanceof Error
                ? err.message
                : "네트워크 오류가 발생했습니다.",
          color: "danger",
        });
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStreamedText("");
      setStreamUserMessage(null);
      setStreamToolCalls([]);
      setStreamApprovals([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThread(targetThreadId) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantThreads }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantMemories }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile }),
      ]);
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  const profile = profileQuery.data;
  const activeLlm = profile?.activeLlm;
  const messages = threadDetailQuery.data?.messages ?? [];
  const approvals = threadDetailQuery.data?.approvals ?? [];

  const renderThreadList = () => (
    <Card
      variant="outlined"
      size="s"
      header={
        <div className="den-row-between">
          <strong>대화 목록</strong>
          <Button
            variant="plain"
            size="xs"
            start={<Icon name="plus" size={14} />}
            disabled={createThreadMutation.isPending}
            onClick={() => createThreadMutation.mutate()}
          >
            새 대화
          </Button>
        </div>
      }
    >
      {threadsQuery.isLoading ? (
        <div className="den-stack-xs">
          <Skeleton shape="text" width="100%" height="36px" />
          <Skeleton shape="text" width="100%" height="36px" />
        </div>
      ) : threads.length === 0 ? (
        <p className="den-muted" style={{ margin: 0 }}>
          아직 대화가 없습니다. 질문을 입력하면 첫 대화가 자동으로 시작됩니다.
        </p>
      ) : (
        <div className="den-chat-thread-list">
          {threads.map((thread) => {
            const active = thread.id === activeThreadId;
            return (
              <div key={thread.id} className="den-row" style={{ gap: "4px", flexWrap: "nowrap" }}>
                <button
                  type="button"
                  className="den-chat-thread-item"
                  data-active={active ? "" : undefined}
                  onClick={() => {
                    setSelectedThreadId(thread.id);
                    threadsDrawerRef.current?.close();
                  }}
                >
                  <span className="den-chat-thread-meta">
                    <span className="den-chat-thread-title">{thread.title}</span>
                    <span className="den-chat-thread-time">
                      {formatShortTime(thread.lastMessageAt)}
                    </span>
                  </span>
                  {thread.pendingApprovalCount > 0 ? (
                    <Badge color="warning" size="xs">
                      {thread.pendingApprovalCount}
                    </Badge>
                  ) : null}
                </button>
                <Button
                  variant="plain"
                  size="xs"
                  aria-label={`${thread.title} 삭제`}
                  onClick={() => deleteThreadMutation.mutate(thread.id)}
                >
                  <Icon name="trash" size={13} />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );

  return (
    <Page
      crumbs={[{ label: "AI 비서" }]}
      maxWidth="full"
      actions={
        <>
          {activeLlm?.configured ? (
            <Badge color="brand" variant="outlined" size="s">
              {activeLlm.providerType} / {activeLlm.model}
            </Badge>
          ) : (
            <Badge color="warning" variant="filled-outlined" size="s">
              LLM 미설정
            </Badge>
          )}
          <span className="den-mobile-only">
            <Button
              variant="outlined"
              size="s"
              onClick={() => threadsDrawerRef.current?.showModal()}
            >
              대화 목록
            </Button>
          </span>
          <Button
            variant="outlined"
            size="s"
            start={<Icon name="sliders" size={14} />}
            onClick={() => {
              if (window.innerWidth <= 1180) {
                mobileDrawerRef.current?.showModal();
              } else {
                setShowContextPanel((prev) => !prev);
              }
            }}
          >
            장착 · 기억
          </Button>
        </>
      }
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          start={<Icon name="plus" size={15} />}
          disabled={createThreadMutation.isPending}
          onClick={() => createThreadMutation.mutate()}
        >
          새 대화
        </Button>
      }
    >
      {profile && !profile.activeLlm.configured ? (
        <Callout color="warning" variant="filled-outlined" size="s">
          <strong>활성 LLM 프로바이더가 설정되지 않았습니다</strong>
          <p>
            개인 비서와 대화하려면 조직 LLM 프로바이더(OpenAI · Anthropic · Google · OpenAI 호환)
            API 키를 등록하거나 <code className="den-mono">DEN_LLM_PROVIDER</code> /{" "}
            <code className="den-mono">DEN_LLM_API_KEY</code> 환경변수를 설정해야 합니다.{" "}
            {isAdmin ? (
              <Link to="/admin/llm" style={{ textDecoration: "underline", fontWeight: 600 }}>
                운영자 LLM 프로바이더 설정 열기
              </Link>
            ) : (
              "운영자(Owner/Admin)에게 LLM 프로바이더 등록을 요청해 주세요."
            )}
          </p>
        </Callout>
      ) : null}

      <div
        className="den-chat-layout"
        data-panel-hidden={!showContextPanel ? "" : undefined}
      >
        <aside className="den-chat-threads den-chat-threads-desktop" aria-label="대화 목록">
          {renderThreadList()}
        </aside>

        <section className="den-chat-main" aria-label="1:1 개인 비서 대화">
          <div className="den-chat-messages">
            {messages.length === 0 && !streaming ? (
              <Card variant="outlined" size="l">
                <div className="den-stack-m">
                  <DenEmptyState
                    kind="unselected"
                    size="s"
                    title={profile?.name ?? "Den 개인 비서"}
                    description="회사 레이어 1 지식과 장착 스킬을 직접 조회하고, 본인 전용 개인 기억을 바탕으로 업무를 지원합니다."
                  />
                  <div className="den-chat-starters">
                    {STARTER_PROMPTS.map((prompt) => (
                      <Button
                        key={prompt}
                        variant="outlined"
                        size="s"
                        start={<Icon name="sparkles" variant="duotone" size={14} />}
                        onClick={() => void handleSend(prompt)}
                      >
                        {prompt}
                      </Button>
                    ))}
                  </div>
                </div>
              </Card>
            ) : null}

            {messages.map((msg) => {
              const msgApprovals = approvals.filter((a) => a.messageId === msg.id);
              return (
                <div key={msg.id} className="den-stack-xs">
                  <div className="den-chat-msg" data-role={msg.role}>
                    <Avatar
                      src={msg.role === "user" ? userAvatarSrc : assistantAvatarSrc}
                      name={msg.role === "user" ? user.displayName : profile?.name ?? "AI 비서"}
                      size="s"
                      color={msg.role === "user" ? "brand" : "neutral"}
                    />
                    <div className="den-chat-bubble">
                      {msg.toolCalls.length > 0 ? (
                        <div className="den-tool-list">
                          {msg.toolCalls.map((call) => (
                            <details key={call.callId} className="den-tool-pill">
                              <summary>
                                <span className="den-row" style={{ gap: "6px" }}>
                                  <Icon
                                    name={call.source === "mcp" ? "link" : "layers"}
                                    size={13}
                                  />
                                  <strong className="den-mono">{call.toolName}</strong>
                                </span>
                                <Badge
                                  size="xs"
                                  color={
                                    call.status === "ok"
                                      ? "success"
                                      : call.status === "approval_required"
                                        ? "warning"
                                        : "danger"
                                  }
                                >
                                  {call.status === "ok"
                                    ? "완료"
                                    : call.status === "approval_required"
                                      ? "승인 필요"
                                      : "오류"}
                                </Badge>
                              </summary>
                              {call.resultPreview ? (
                                <pre className="den-code" style={{ marginTop: "6px" }}>
                                  {call.resultPreview}
                                </pre>
                              ) : null}
                            </details>
                          ))}
                        </div>
                      ) : null}

                      <p className="den-chat-bubble-body">{msg.content}</p>

                      <div className="den-chat-bubble-meta">
                        <span>{formatShortTime(msg.createdAt)}</span>
                        {msg.modelUsed ? <span className="den-mono">{msg.modelUsed}</span> : null}
                      </div>
                    </div>
                  </div>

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
                </div>
              );
            })}

            {/* 메시지에 연결되지 않은 대기 승인 카드 표시 */}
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
              <div className="den-chat-msg" data-role="user">
                <Avatar src={userAvatarSrc} name={user.displayName} size="s" color="brand" />
                <div className="den-chat-bubble">
                  <p className="den-chat-bubble-body">{streamUserMessage.content}</p>
                </div>
              </div>
            ) : null}

            {streaming ? (
              <div className="den-stack-xs">
                <div className="den-chat-msg" data-role="assistant">
                  <Avatar
                    src={assistantAvatarSrc}
                    name={profile?.name ?? "AI 비서"}
                    size="s"
                    color="neutral"
                  />
                  <div className="den-chat-bubble">
                    {streamToolCalls.length > 0 ? (
                      <div className="den-tool-list">
                        {streamToolCalls.map((call) => (
                          <div key={call.callId} className="den-tool-pill">
                            <div className="den-row-between">
                              <span className="den-mono">{call.toolName}</span>
                              <Badge color="brand" size="xs">
                                {call.resultPreview ? "완료" : "실행 중"}
                              </Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <p className="den-chat-bubble-body">
                      {streamedText || "생각하고 있습니다..."}
                    </p>
                    <div className="den-row" style={{ gap: "6px" }}>
                      <Spinner size="s" label="응답 생성 중" />
                      <span className="den-muted">실시간 응답 중</span>
                    </div>
                  </div>
                </div>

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
              </div>
            ) : null}

            <div ref={messagesEndRef} />
          </div>

          <div className="den-chat-composer">
            <Textarea
              rows={3}
              placeholder="질문이나 요청을 입력하세요 (Enter 전송 · Shift+Enter 줄바꿈)..."
              value={composerText}
              disabled={streaming}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={handleComposerKeyDown}
            />
            <div className="den-row-between">
              <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                내부 코어(*Facade) 직접 호출 · 쓰기 작업은 승인 카드로 확인
              </span>
              <div className="den-row">
                {streaming ? (
                  <Button
                    variant="outlined"
                    color="danger"
                    size="s"
                    start={<Icon name="close" size={14} />}
                    onClick={handleStopStreaming}
                  >
                    중지
                  </Button>
                ) : (
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    disabled={!composerText.trim()}
                    start={<Icon name="arrow-up" size={15} />}
                    onClick={() => void handleSend()}
                  >
                    전송
                  </Button>
                )}
              </div>
            </div>
          </div>
        </section>

        {showContextPanel && profile ? (
          <aside className="den-chat-context den-chat-context-desktop" aria-label="비서 맥락 패널">
            <AssistantContextPanel profile={profile} memories={memoriesQuery.data ?? []} />
          </aside>
        ) : null}
      </div>

      <Drawer
        id="den-assistant-threads-drawer"
        ref={threadsDrawerRef}
        placement="start"
        label="대화 목록"
      >
        <div className="den-drawer-body">
          <div className="den-row-between">
            <strong>대화 목록</strong>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => threadsDrawerRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {renderThreadList()}
        </div>
      </Drawer>

      <Drawer
        id="den-assistant-context-drawer"
        ref={mobileDrawerRef}
        placement="end"
        label="장착 스킬 · 개인 기억 · 비서 설정"
      >
        <div className="den-drawer-body">
          <div className="den-row-between">
            <strong>장착 · 개인 기억 · 설정</strong>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => mobileDrawerRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {profile ? (
            <AssistantContextPanel profile={profile} memories={memoriesQuery.data ?? []} />
          ) : null}
        </div>
      </Drawer>
    </Page>
  );
}
