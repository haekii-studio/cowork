import { useEffect, useState } from "react";
import { Avatar, Badge, Button } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import type {
  ChatApprovalView,
  ChatAttachmentView,
  ChatMessageView,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import { AttachmentCardList } from "@/shared/ui/rich-editor/attachment-components";
import { DenRichMessageView } from "@/shared/ui/rich-editor/den-rich-message-view";

const QUICK_EMOJIS = ["👍", "❤️", "👀", "✅"] as const;

const APPROVAL_STATUS_META: Record<
  ChatApprovalView["status"],
  { label: string; color: "warning" | "success" | "neutral" | "danger" }
> = {
  pending: { label: "승인 대기", color: "warning" },
  executed: { label: "실행 완료", color: "success" },
  rejected: { label: "거절됨", color: "neutral" },
  failed: { label: "실행 실패", color: "danger" },
};

function formatClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

interface MessageItemRowProps {
  message: ChatMessageView;
  currentUserId: string;
  grouped: boolean;
  dateDividerLabel: string | null;
  showUnreadDivider: boolean;
  optimistic?: boolean;
  touchActionsOpen?: boolean;
  onToggleTouchActions?: () => void;
  approvalBusyId?: string | null;
  onReply: (message: ChatMessageView) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onDelete: (messageId: string) => void;
  onDecideApproval: (approvalId: string, decision: "approve" | "reject") => void;
  onPreviewImage: (attachment: ChatAttachmentView) => void;
}

export function MessageItemRow({
  message,
  currentUserId,
  grouped,
  dateDividerLabel,
  showUnreadDivider,
  optimistic = false,
  touchActionsOpen = false,
  onToggleTouchActions,
  approvalBusyId,
  onReply,
  onToggleReaction,
  onDelete,
  onDecideApproval,
  onPreviewImage,
}: MessageItemRowProps) {
  const { avatarStyle } = useDenTheme();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = window.setTimeout(() => setConfirmingDelete(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmingDelete]);

  const isMine = message.senderType === "user" && message.senderUserId === currentUserId;
  const isSystem =
    message.senderType === "system" ||
    message.messageKind === "system" ||
    message.messageKind === "context_reset";

  return (
    <div className="den-msg-row-wrap">
      {dateDividerLabel ? (
        <div className="den-msg-divider" role="separator">
          <span>{dateDividerLabel}</span>
        </div>
      ) : null}

      {showUnreadDivider ? (
        <div className="den-msg-divider den-msg-divider-unread" role="separator">
          <span>여기까지 읽었습니다</span>
        </div>
      ) : null}

      {isSystem ? (
        <div
          className="den-msg-system-line"
          data-kind={message.messageKind}
          role="status"
        >
          {message.messageKind === "context_reset" ? (
            <Icon name="refresh" size={13} />
          ) : null}
          <span>{message.bodyText}</span>
        </div>
      ) : (
        <article
          className="den-msg-item"
          data-grouped={grouped ? "" : undefined}
          data-mine={isMine ? "" : undefined}
          data-bot={message.senderType === "bot" ? "" : undefined}
          data-optimistic={optimistic ? "" : undefined}
          data-actions-open={touchActionsOpen ? "" : undefined}
          onClick={(e) => {
            if (message.deleted || optimistic || !onToggleTouchActions) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest("button, a, input, summary, .den-msg-hover-bar")) return;
            onToggleTouchActions();
          }}
        >
          <div className="den-msg-gutter">
            {grouped ? (
              <time className="den-msg-gutter-time" dateTime={message.createdAt}>
                {formatClockTime(message.createdAt)}
              </time>
            ) : message.senderType === "bot" ? (
              <BotAvatar
                shape={message.senderAvatarShape ?? "cat"}
                color={message.senderAvatarColor ?? "emerald"}
                avatarUrl={message.senderAvatarUrl}
                size="s"
              />
            ) : (
              <Avatar
                src={avatarPresetDataUri({
                  style: avatarStyle,
                  seed: message.senderUserId ?? message.senderName,
                })}
                name={message.senderName}
                size="s"
                color="brand"
              />
            )}
          </div>

          <div className="den-msg-content">
            {!grouped ? (
              <div className="den-msg-meta-row">
                <span className="den-msg-sender">{message.senderName}</span>
                {message.senderType === "bot" ? (
                  <Badge color="brand" variant="outlined" size="xs">
                    AI 봇
                  </Badge>
                ) : null}
                {message.messageKind === "proactive" ? (
                  <Badge color="success" variant="filled" size="xs">
                    예약 보고
                  </Badge>
                ) : null}
                <time className="den-msg-time" dateTime={message.createdAt}>
                  {optimistic ? "전송 중..." : formatClockTime(message.createdAt)}
                </time>
                {message.modelUsed ? (
                  <span className="den-msg-model den-mono">{message.modelUsed}</span>
                ) : null}
              </div>
            ) : null}

            {message.replyTo ? (
              <div className="den-msg-reply-quote">
                <Icon name="reply" size={12} />
                <strong>{message.replyTo.senderName}</strong>
                <span>{message.replyTo.bodyText}</span>
              </div>
            ) : null}

            {message.deleted ? (
              <p className="den-msg-deleted">삭제된 메시지입니다.</p>
            ) : (
              <>
                <DenRichMessageView bodyText={message.bodyText} bodyDoc={message.bodyDoc} />

                <AttachmentCardList
                  attachments={message.attachments}
                  onPreviewImage={onPreviewImage}
                />

                {message.toolCalls.length > 0 ? (
                  <details className="den-msg-tools-box">
                    <summary>
                      <Icon name="sparkles" size={13} />
                      <span>도구 {message.toolCalls.length}건 사용</span>
                    </summary>
                    <div className="den-msg-tools-list">
                      {message.toolCalls.map((tc) => (
                        <div key={tc.callId} className="den-msg-tool-row">
                          <span className="den-mono">{tc.toolName}</span>
                          <Badge
                            size="xs"
                            variant="outlined"
                            color={
                              tc.status === "error"
                                ? "danger"
                                : tc.status === "approval_required"
                                  ? "warning"
                                  : "success"
                            }
                          >
                            {tc.status === "ok"
                              ? "완료"
                              : tc.status === "approval_required"
                                ? "승인 요청"
                                : "오류"}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </details>
                ) : null}

                {message.approvals.length > 0 ? (
                  <div className="den-stack-xs" style={{ marginTop: "6px" }}>
                    {message.approvals.map((approval) => {
                      const meta = APPROVAL_STATUS_META[approval.status];
                      const canDecide =
                        approval.status === "pending" &&
                        approval.requestedByUserId === currentUserId;
                      return (
                        <div
                          key={approval.id}
                          className="den-approval-card"
                          data-status={approval.status}
                        >
                          <div className="den-approval-head">
                            <div className="den-approval-title-group">
                              <Icon name="shield" variant="duotone" size={15} />
                              <strong className="den-approval-title">{approval.title}</strong>
                              <span className="den-mono den-muted">{approval.toolName}</span>
                            </div>
                            <Badge color={meta.color} variant="filled" size="xs" shape="pill">
                              {meta.label}
                            </Badge>
                          </div>
                          {approval.summary ? (
                            <p className="den-approval-summary">{approval.summary}</p>
                          ) : null}
                          <div className="den-approval-foot">
                            {canDecide ? (
                              <div className="den-row" style={{ gap: "6px" }}>
                                <Button
                                  variant="accent"
                                  color="brand"
                                  size="xs"
                                  disabled={approvalBusyId === approval.id}
                                  start={<Icon name="check" size={13} />}
                                  onClick={() => onDecideApproval(approval.id, "approve")}
                                >
                                  승인 및 실행
                                </Button>
                                <Button
                                  variant="outlined"
                                  color="neutral"
                                  size="xs"
                                  disabled={approvalBusyId === approval.id}
                                  onClick={() => onDecideApproval(approval.id, "reject")}
                                >
                                  거절
                                </Button>
                              </div>
                            ) : (
                              <span className="den-muted">
                                {approval.resultSummary ??
                                  (approval.status === "pending"
                                    ? "요청자 승인 대기 중"
                                    : "처리됨")}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {message.reactions.length > 0 ? (
                  <div className="den-msg-reactions">
                    {message.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        className="den-msg-reaction-pill"
                        data-reacted={r.reactedByMe ? "" : undefined}
                        onClick={() => onToggleReaction(message.id, r.emoji)}
                      >
                        <span>{r.emoji}</span>
                        <span className="den-tabular">{r.count}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            )}
          </div>

          {!message.deleted && !optimistic ? (
            <div className="den-msg-hover-bar" role="toolbar" aria-label="메시지 동작">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="den-msg-hover-btn"
                  aria-label={`${emoji} 반응`}
                  onClick={() => onToggleReaction(message.id, emoji)}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                className="den-msg-hover-btn"
                aria-label="답장"
                title="답장"
                onClick={() => onReply(message)}
              >
                <Icon name="reply" size={14} />
              </button>
              {isMine ? (
                confirmingDelete ? (
                  <button
                    type="button"
                    className="den-msg-hover-confirm"
                    aria-label="삭제 확인"
                    onClick={() => {
                      setConfirmingDelete(false);
                      onDelete(message.id);
                    }}
                  >
                    삭제 확인
                  </button>
                ) : (
                  <button
                    type="button"
                    className="den-msg-hover-btn den-msg-hover-danger"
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
}
