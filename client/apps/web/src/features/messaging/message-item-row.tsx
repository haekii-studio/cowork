import { memo, useEffect, useState } from "react";
import type {
  AvatarArtStyle,
  ChatApprovalView,
  ChatAttachmentView,
  ChatMessageView,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { Icon, type IconName } from "@/shared/ui/icon";
import { AttachmentCardList } from "@/shared/ui/rich-editor/attachment-components";
import { CoworkRichMessageView } from "@/shared/ui/rich-editor/cowork-rich-message-view";

const REACTION_DEFS: ReadonlyArray<{
  key: string;
  label: string;
  icon: IconName;
  activeColor: string;
}> = [
  { key: "check", label: "확인", icon: "check-circle", activeColor: "var(--hkui-sys-color-success-on-quiet)" },
  { key: "like", label: "좋아요", icon: "like", activeColor: "var(--hkui-sys-color-info-on-quiet)" },
  { key: "heart", label: "공감", icon: "heart", activeColor: "var(--hkui-sys-color-danger-on-quiet)" },
];

function resolveReactionMeta(raw: string): {
  label: string;
  icon: IconName;
  activeColor: string;
} {
  if (raw === "check" || raw === "✅") {
    return { label: "확인", icon: "check-circle", activeColor: "var(--hkui-sys-color-success-on-quiet)" };
  }
  if (raw === "like" || raw === "👍") {
    return { label: "좋아요", icon: "like", activeColor: "var(--hkui-sys-color-info-on-quiet)" };
  }
  if (raw === "heart" || raw === "❤️") {
    return { label: "공감", icon: "heart", activeColor: "var(--hkui-sys-color-danger-on-quiet)" };
  }
  if (raw === "sparkles" || raw === "👀") {
    return { label: "주목", icon: "sparkles", activeColor: "var(--hkui-sys-color-warning-on-quiet)" };
  }
  return { label: raw, icon: "smile", activeColor: "var(--hkui-sys-color-text-quiet)" };
}

const APPROVAL_STATUS_META: Record<
  ChatApprovalView["status"],
  { label: string; bg: string; fg: string; dot: string }
> = {
  pending: {
    label: "승인 대기",
    bg: "var(--hkui-sys-color-warning-fill-quiet)",
    fg: "var(--hkui-sys-color-warning-on-quiet)",
    dot: "var(--hkui-sys-color-warning-fill-loud)",
  },
  executed: {
    label: "실행 완료",
    bg: "var(--hkui-sys-color-success-fill-quiet)",
    fg: "var(--hkui-sys-color-success-on-quiet)",
    dot: "var(--hkui-sys-color-success-fill-loud)",
  },
  rejected: {
    label: "거절됨",
    bg: "var(--hkui-sys-color-neutral-fill-quiet)",
    fg: "var(--hkui-sys-color-text-quiet)",
    dot: "var(--hkui-sys-color-text-quiet)",
  },
  failed: {
    label: "실행 실패",
    bg: "var(--hkui-sys-color-danger-fill-quiet)",
    fg: "var(--hkui-sys-color-danger-on-quiet)",
    dot: "var(--hkui-sys-color-danger-fill-loud)",
  },
};

function formatClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

interface MessageItemRowProps {
  message: ChatMessageView;
  currentUserId: string;
  grouped: boolean;
  dateDividerLabel: string | null;
  showUnreadDivider: boolean;
  optimistic?: boolean;
  bookmarked?: boolean;
  replyCount?: number;
  lastReplyAt?: string;
  replyParticipants?: ReadonlyArray<{
    name: string;
    seed: string;
    isBot: boolean;
    avatarShape?: string | null;
    avatarColor?: string | null;
    avatarStyle?: AvatarArtStyle | string | null;
    avatarUrl?: string | null;
    avatarDominantColor?: string | null;
  }>;
  touchActionsOpen?: boolean;
  onToggleTouchActions?: (messageId: string) => void;
  approvalBusyId?: string | null;
  onReply: (message: ChatMessageView) => void;
  onOpenThread: (message: ChatMessageView) => void;
  onToggleBookmark: (message: ChatMessageView) => void;
  onOpenArtifact?: (message: ChatMessageView) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onDelete: (messageId: string) => void;
  onDecideApproval: (approvalId: string, decision: "approve" | "reject") => void;
  onPreviewImage: (attachment: ChatAttachmentView) => void;
}

export const MessageItemRow = memo(function MessageItemRow({
  message,
  currentUserId,
  grouped,
  dateDividerLabel,
  showUnreadDivider,
  optimistic = false,
  bookmarked = false,
  replyCount = 0,
  lastReplyAt,
  replyParticipants = [],
  touchActionsOpen = false,
  onToggleTouchActions,
  approvalBusyId,
  onReply,
  onOpenThread,
  onToggleBookmark,
  onOpenArtifact,
  onToggleReaction,
  onDelete,
  onDecideApproval,
  onPreviewImage,
}: MessageItemRowProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = window.setTimeout(() => setConfirmingDelete(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmingDelete]);

  const isMine = message.senderType === "user" && message.senderUserId === currentUserId;
  const isAgent = message.senderType === "bot";
  const isSystem =
    message.senderType === "system" ||
    message.messageKind === "system" ||
    message.messageKind === "context_reset";

  return (
    <div className="cowork-msg-row-wrap">
      {dateDividerLabel ? (
        <div className="flex items-center gap-3 my-3 px-1" role="separator">
          <div className="h-px flex-1 bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_75%,transparent)]" />
          <span className="h-6 px-3 rounded-full bg-surface border border-surface/80 text-[11.5px] font-medium text-quiet inline-flex items-center shrink-0">
            {dateDividerLabel}
          </span>
          <div className="h-px flex-1 bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_75%,transparent)]" />
        </div>
      ) : null}

      {showUnreadDivider ? (
        <div className="flex items-center gap-3 my-2 px-1" role="separator">
          <div className="h-px flex-1 bg-danger/45" />
          <span className="text-[11px] font-semibold text-danger-on-quiet shrink-0">
            여기부터 새 메시지
          </span>
          <div className="h-px flex-1 bg-danger/45" />
        </div>
      ) : null}

      {isSystem ? (
        <div className="flex items-center gap-2.5 px-2 py-1.5 text-[12px] text-quiet" role="status">
          <span className="w-5 inline-flex items-center justify-center shrink-0 text-quiet/75">
            <Icon
              name={message.messageKind === "context_reset" ? "refresh" : "users"}
              size={13}
            />
          </span>
          <span className="truncate">{message.bodyText}</span>
          <span className="text-[11px] text-quiet/75 whitespace-nowrap shrink-0">
            {formatClockTime(message.createdAt)}
          </span>
        </div>
      ) : (
        <article
          className={`group relative rounded-[10px] px-2 -mx-2 transition-colors hover:bg-surface-hover active:bg-surface-active ${
            grouped ? "py-1" : "py-2 mt-1"
          } ${optimistic ? "opacity-75" : ""}`}
          data-actions-open={touchActionsOpen ? "" : undefined}
          onClick={(e) => {
            if (message.deleted || optimistic || !onToggleTouchActions) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest("button, a, input, summary, [role='toolbar']")) return;
            onToggleTouchActions(message.id);
          }}
        >
          {/* 인용 답장 연결선 */}
          {message.replyTo ? (
            <div className="flex items-center gap-2 pl-[16px] mb-1 text-[12px] text-quiet">
              <span
                className="w-[20px] h-3 border-l-[1.5px] border-t-[1.5px] border-neutral-normal rounded-tl-[6px] inline-block shrink-0 mt-1"
                aria-hidden="true"
              />
              <span className="font-medium text-normal shrink-0">
                {message.replyTo.senderName}
              </span>
              <span className="truncate">
                {message.replyTo.deleted ? "삭제된 메시지예요." : message.replyTo.bodyText}
              </span>
            </div>
          ) : null}

          <div className="flex items-start gap-3">
            <div className="w-8 shrink-0 flex justify-center">
              {grouped ? (
                <time
                  className="text-[10.5px] text-quiet/75 opacity-0 group-hover:opacity-100 leading-[22px] whitespace-nowrap transition-opacity"
                  dateTime={message.createdAt}
                >
                  {formatClockTime(message.createdAt)}
                </time>
              ) : isAgent ? (
                <BotAvatar
                  shape={message.senderAvatarShape}
                  color={message.senderAvatarColor}
                  avatarStyle={message.senderAvatarStyle}
                  avatarUrl={message.senderAvatarUrl}
                  dominantColor={message.senderAvatarDominantColor}
                  size="s"
                  className="!w-8 !h-8 !rounded-[9px]"
                />
              ) : (
                <UserAvatar
                  seed={message.senderUserId ?? message.senderName}
                  member={message.senderAvatarShape}
                  avatarStyle={message.senderAvatarStyle}
                  bgColor={message.senderAvatarColor}
                  avatarUrl={message.senderAvatarUrl}
                  dominantColor={message.senderAvatarDominantColor}
                  size={32}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              {!grouped ? (
                <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                  <span className="text-[14px] font-semibold text-normal">
                    {message.senderName}
                  </span>
                  {isAgent ? (
                    <span className="cowork-ai-tag" aria-label="에이전트">
                      AI
                    </span>
                  ) : null}
                  {message.messageKind === "proactive" ? (
                    <span className="px-1.5 py-[1px] rounded-[4px] bg-success-quiet text-success-on-quiet text-[10.5px] font-medium">
                      예약 실행
                    </span>
                  ) : null}
                  <time className="text-[11.5px] text-quiet ml-0.5" dateTime={message.createdAt}>
                    {optimistic ? "전송 중..." : formatClockTime(message.createdAt)}
                  </time>
                  {message.modelUsed ? (
                    message.modelUsed.startsWith("local:") ? (
                      <span className="inline-flex items-center gap-1 h-4 px-1.5 rounded-[4px] bg-surface-lowered text-[10.5px] font-mono text-quiet">
                        로컬 · {message.modelUsed.slice("local:".length)}
                      </span>
                    ) : (
                      <span className="text-[11px] text-quiet/75 font-mono">
                        {message.modelUsed}
                      </span>
                    )
                  ) : null}
                </div>
              ) : null}

              {message.deleted ? (
                <p className="text-[13.5px] text-quiet italic m-0">삭제된 메시지예요.</p>
              ) : (
                <>
                  {/* 통합 세로 타임라인 스텝퍼 (A-1: 중첩 박스 없음) */}
                  {message.toolCalls.length > 0 ? (
                    <details className="my-1.5 text-[12.5px] text-quiet group/steps">
                      <summary className="cursor-pointer select-none inline-flex items-center gap-1.5 py-0.5 hover:text-normal">
                        <Icon name="cpu-bolt" size={14} className="text-quiet" />
                        <span className="font-medium">도구 {message.toolCalls.length}개 실행</span>
                        <Icon
                          name="chevron-down"
                          size={12}
                          className="transition-transform group-open/steps:rotate-180"
                        />
                      </summary>
                      <div className="mt-2 ml-2 pl-4 border-l border-surface flex flex-col gap-2">
                        {message.toolCalls.map((tc) => (
                          <div key={tc.callId} className="relative flex flex-col gap-0.5">
                            <span
                              className="absolute -left-[20.5px] top-[5px] w-2 h-2 rounded-full border-2 border-[var(--hkui-sys-color-surface-default)]"
                              style={{
                                backgroundColor:
                                  tc.status === "error"
                                    ? "#DC2626"
                                    : tc.status === "approval_required"
                                      ? "#D97706"
                                      : "#16A34A",
                              }}
                              aria-hidden="true"
                            />
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[12px] text-normal">
                                {tc.toolName}
                              </span>
                              <span className="text-[11px] text-quiet">
                                {tc.status === "ok"
                                  ? "완료"
                                  : tc.status === "approval_required"
                                    ? "승인 필요"
                                    : "오류"}
                              </span>
                            </div>
                            {tc.resultPreview ? (
                              <span className="text-[11.5px] text-quiet truncate max-w-[520px]">
                                {tc.resultPreview}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : null}

                  <CoworkRichMessageView bodyText={message.bodyText} bodyDoc={message.bodyDoc} />

                  <AttachmentCardList
                    attachments={message.attachments}
                    onPreviewImage={onPreviewImage}
                  />

                  {/* 쓰기 승인 Diff 카드 (A-2) */}
                  {message.approvals.length > 0 ? (
                    <div className="flex flex-col gap-2 mt-2">
                      {message.approvals.map((approval) => {
                        const meta = APPROVAL_STATUS_META[approval.status];
                        const canDecide =
                          approval.status === "pending" &&
                          approval.requestedByUserId === currentUserId;
                        const argsEntries = Object.entries(approval.toolArgs ?? {});
                        return (
                          <div
                            key={approval.id}
                            className="max-w-[520px] rounded-[12px] border border-surface/85 bg-surface p-3.5"
                            role="region"
                            aria-label={`${approval.title} 승인 요청`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-6 h-6 rounded-[6px] bg-brand-quiet text-normal inline-flex items-center justify-center shrink-0">
                                  <Icon name="shield-lock" variant="duotone" size={14} />
                                </span>
                                <span className="text-[13px] font-semibold text-normal truncate">
                                  {approval.title}
                                </span>
                              </div>
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium shrink-0"
                                style={{ backgroundColor: meta.bg, color: meta.fg }}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: meta.dot }}
                                />
                                {meta.label}
                              </span>
                            </div>

                            {approval.summary ? (
                              <p className="text-[12.5px] text-quiet leading-[1.5] m-0 mb-2.5">
                                {approval.summary}
                              </p>
                            ) : null}

                            {argsEntries.length > 0 ? (
                              <div className="rounded-[8px] bg-surface-raised border border-surface/75 p-2.5 mb-2.5 font-mono text-[11.5px] leading-[1.55] overflow-x-auto">
                                <div className="text-quiet mb-1">{approval.toolName}</div>
                                {argsEntries.map(([k, v]) => (
                                  <div key={k} className="text-success-on-quiet bg-success-quiet/65 px-1.5 rounded-[3px]">
                                    + {k}: {JSON.stringify(v)}
                                  </div>
                                ))}
                              </div>
                            ) : null}

                            <div className="flex items-center gap-2 pt-2 border-t border-surface/65">
                              {canDecide ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={approvalBusyId === approval.id}
                                    className="h-8 px-3.5 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud text-[12px] font-medium disabled:opacity-50"
                                    onClick={() => onDecideApproval(approval.id, "approve")}
                                  >
                                    승인 및 실행
                                  </button>
                                  <button
                                    type="button"
                                    disabled={approvalBusyId === approval.id}
                                    className="cowork-btn-secondary h-8 px-3 text-[12px]"
                                    onClick={() => onDecideApproval(approval.id, "reject")}
                                  >
                                    거절
                                  </button>
                                </>
                              ) : (
                                <span className="text-[12px] text-quiet">
                                  {approval.resultSummary ??
                                    (approval.status === "pending"
                                      ? "요청자 승인 대기 중이에요"
                                      : "처리가 완료되었어요")}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* Solar 아이콘 구조화 반응 필 (이모지 금지) */}
                  {message.reactions.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {message.reactions.map((r) => {
                        const meta = resolveReactionMeta(r.emoji);
                        return (
                          <button
                            key={r.emoji}
                            type="button"
                            className={`h-6 px-2 rounded-full inline-flex items-center gap-1 text-[11.5px] font-medium transition-colors ${
                              r.reactedByMe
                                ? "bg-brand-quiet text-normal"
                                : "bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-normal"
                            }`}
                            onClick={() => onToggleReaction(message.id, r.emoji)}
                          >
                            <Icon
                              name={meta.icon}
                              variant={r.reactedByMe ? "duotone" : "linear"}
                              size={12.5}
                              style={{ color: r.reactedByMe ? meta.activeColor : "var(--hkui-sys-color-text-quiet)" }}
                            />
                            <span>{meta.label}</span>
                            <span className="tabular-nums text-quiet">{r.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* 스레드 요약 행 */}
                  {replyCount > 0 ? (
                    <button
                      type="button"
                      className="mt-2 -ml-1.5 h-8 pl-1.5 pr-2.5 rounded-[8px] hover:bg-surface-hover active:bg-surface-active inline-flex items-center gap-2 text-[12px] transition-colors"
                      onClick={() => onOpenThread(message)}
                    >
                      <span className="flex items-center -space-x-1.5">
                        {replyParticipants.slice(0, 3).map((p, idx) =>
                          p.isBot ? (
                            <BotAvatar
                              key={`${p.seed}-${idx}`}
                              shape={p.avatarShape}
                              color={p.avatarColor}
                              avatarStyle={p.avatarStyle}
                              avatarUrl={p.avatarUrl}
                              dominantColor={p.avatarDominantColor}
                              size="xs"
                              className="!w-[18px] !h-[18px] !rounded-[5px] ring-1 ring-[var(--hkui-sys-color-surface-default)]"
                            />
                          ) : (
                            <UserAvatar
                              key={`${p.seed}-${idx}`}
                              seed={p.seed}
                              member={p.avatarShape}
                              avatarStyle={p.avatarStyle}
                              bgColor={p.avatarColor}
                              avatarUrl={p.avatarUrl}
                              dominantColor={p.avatarDominantColor}
                              size={18}
                              className="rounded-full ring-1 ring-[var(--hkui-sys-color-surface-default)]"
                            />
                          ),
                        )}
                      </span>
                      <span className="font-semibold text-info-on-quiet">답글 {replyCount}개</span>
                      {lastReplyAt ? (
                        <span className="text-quiet">
                          마지막 답글 {formatClockTime(lastReplyAt)}
                        </span>
                      ) : null}
                      <Icon name="chevron-right" size={12} className="text-quiet/75" />
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {/* 우상단 L2 호버 액션 툴바 */}
          {!message.deleted && !optimistic ? (
            <div
              className={`absolute right-2 -top-3 z-10 h-8 px-1 rounded-[9px] cowork-l2-overlay inline-flex items-center gap-0.5 transition-opacity ${
                touchActionsOpen
                  ? "opacity-100 pointer-events-auto"
                  : "opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto"
              }`}
              role="toolbar"
              aria-label="메시지 동작"
            >
              {REACTION_DEFS.map((def) => (
                <button
                  key={def.key}
                  type="button"
                  className="w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                  aria-label={`${def.label} 반응`}
                  title={def.label}
                  onClick={() => onToggleReaction(message.id, def.key)}
                >
                  <Icon name={def.icon} size={14} />
                </button>
              ))}
              <button
                type="button"
                className="w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                aria-label="답장"
                title="답장"
                onClick={() => onReply(message)}
              >
                <Icon name="reply-msg" size={14} />
              </button>
              <button
                type="button"
                className="w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                aria-label="스레드 열기"
                title="스레드"
                onClick={() => onOpenThread(message)}
              >
                <Icon name="reply" size={14} />
              </button>
              <button
                type="button"
                className={`w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active inline-flex items-center justify-center ${
                  bookmarked ? "text-normal" : "text-quiet hover:text-normal"
                }`}
                aria-label={bookmarked ? "북마크 해제" : "북마크 저장"}
                title={bookmarked ? "북마크 해제" : "저장"}
                onClick={() => onToggleBookmark(message)}
              >
                <Icon name="bookmark" variant={bookmarked ? "duotone" : "linear"} size={14} />
              </button>
              {isAgent && onOpenArtifact ? (
                <button
                  type="button"
                  className="w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                  aria-label="아티팩트로 열기"
                  title="아티팩트"
                  onClick={() => onOpenArtifact(message)}
                >
                  <Icon name="document" size={14} />
                </button>
              ) : null}
              {isMine ? (
                confirmingDelete ? (
                  <button
                    type="button"
                    className="h-6 px-2 rounded-[5px] bg-danger-quiet hover:opacity-85 active:opacity-75 text-danger-on-quiet text-[11px] font-medium transition-opacity cursor-pointer"
                    aria-label="삭제 확인"
                    onClick={() => {
                      setConfirmingDelete(false);
                      onDelete(message.id);
                    }}
                  >
                    확인
                  </button>
                ) : (
                  <button
                    type="button"
                    className="w-7 h-7 rounded-[6px] hover:bg-danger-quiet text-quiet hover:text-danger-on-quiet inline-flex items-center justify-center"
                    aria-label="삭제"
                    title="삭제"
                    onClick={() => setConfirmingDelete(true)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                )
              ) : null}
            </div>
          ) : null}
        </article>
      )}
    </div>
  );
});
