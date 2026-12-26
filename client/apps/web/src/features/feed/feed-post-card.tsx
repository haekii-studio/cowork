import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Avatar, Badge, Button, Card, Tooltip } from "@haekii-studio/ui-react";
import { ChatMarkdown } from "@/features/assistant/chat-markdown";
import { Icon } from "@/shared/ui/icon";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import type { FeedPostView, FeedReactionEmoji } from "@/shared/api/types";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";

interface FeedPostCardProps {
  post: FeedPostView;
  onToggleReaction: (postId: string, emoji: FeedReactionEmoji) => void;
  onTogglePin: (postId: string, pinned: boolean) => void;
  onDelete: (postId: string) => void;
  busy?: boolean;
}

const REACTION_OPTIONS: ReadonlyArray<{
  emoji: FeedReactionEmoji;
  glyph: string;
  label: string;
}> = [
  { emoji: "thumbs_up", glyph: "👍", label: "좋아요" },
  { emoji: "heart", glyph: "❤️", label: "공감" },
  { emoji: "sparkles", glyph: "✨", label: "유용함" },
  { emoji: "rocket", glyph: "🚀", label: "응원" },
  { emoji: "eyes", glyph: "👀", label: "확인" },
];

function formatRelativeTime(iso: string): string {
  const target = new Date(iso);
  const diffMs = Date.now() - target.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "방금 전";
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}시간 전`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}일 전`;
  return target.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function FeedPostCard({
  post,
  onToggleReaction,
  onTogglePin,
  onDelete,
  busy = false,
}: FeedPostCardProps) {
  const { crew } = useCoworkTheme();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const resolvedCrew =
    post.authorAvatarStyle === "glyph"
      ? "glyph"
      : post.authorAvatarStyle === "bite"
        ? "bite"
        : crew;

  const avatarSrc = useMemo(
    () =>
      avatarPresetDataUri({
        crew: resolvedCrew,
        seed: post.authorHandle || post.authorName,
      }),
    [resolvedCrew, post.authorHandle, post.authorName],
  );

  const reactionMap = useMemo(() => {
    const map = new Map<FeedReactionEmoji, { count: number; reactedByMe: boolean }>();
    for (const item of post.reactions) {
      map.set(item.emoji, { count: item.count, reactedByMe: item.reactedByMe });
    }
    return map;
  }, [post.reactions]);

  const badgeColor =
    post.authorType === "agent" ? "brand" : post.authorType === "system" ? "warning" : "neutral";
  const primaryKindBadge =
    post.postKind === "agent_report"
      ? { color: "brand" as const, label: "에이전트 보고" }
      : post.postKind === "announcement"
        ? { color: "warning" as const, label: "공지" }
        : post.postKind === "approval_notice"
          ? { color: "success" as const, label: "승인 알림" }
          : null;

  return (
    <Card variant="outlined" size="m">
      <article className="cowork-feed-card">
        <header className="cowork-feed-card-head">
          <div className="cowork-feed-author">
            <Avatar
              src={avatarSrc}
              name={post.authorName}
              size="m"
              color={post.authorType === "agent" ? "brand" : "neutral"}
            />
            <div className="cowork-feed-author-meta">
              <div className="cowork-feed-author-line">
                <span className="cowork-feed-author-name">{post.authorName}</span>
                {primaryKindBadge ? (
                  <Badge color={primaryKindBadge.color} variant="outlined" size="xs">
                    {primaryKindBadge.label}
                  </Badge>
                ) : post.authorBadge ? (
                  <Badge color={badgeColor} variant="filled" size="xs">
                    {post.authorBadge}
                  </Badge>
                ) : null}
                {post.pinned ? (
                  <span className="cowork-muted" style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "var(--hkui-sys-font-size-xs)" }}>
                    <Icon name="bookmark" variant="duotone" size={12} />
                    <span>고정됨</span>
                  </span>
                ) : null}
              </div>

              <div className="cowork-feed-subline">
                <span className="cowork-mono">{post.authorHandle}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={post.createdAt} title={new Date(post.createdAt).toLocaleString("ko-KR")}>
                  {formatRelativeTime(post.createdAt)}
                </time>
                {post.visibility === "project" ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                      <Icon name="folder" size={11} />
                      <span>{post.projectName ?? post.projectSlug ?? "프로젝트 한정"}</span>
                    </span>
                  </>
                ) : null}
                {post.visibility === "admin_only" ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                      <Icon name="lock" size={11} />
                      <span>운영자 전용</span>
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {post.canPin || post.canDelete ? (
            <div className="cowork-feed-actions">
              {post.canPin ? (
                <Tooltip content={post.pinned ? "상단 고정 해제" : "상단 고정"}>
                  <Button
                    variant="plain"
                    size="s"
                    disabled={busy}
                    aria-label={post.pinned ? "상단 고정 해제" : "상단 고정"}
                    onClick={() => onTogglePin(post.id, !post.pinned)}
                  >
                    <Icon name="bookmark" variant={post.pinned ? "solid" : "linear"} size={15} />
                  </Button>
                </Tooltip>
              ) : null}

              {post.canDelete ? (
                <Tooltip content="게시물 삭제">
                  <Button
                    variant="plain"
                    size="s"
                    disabled={busy}
                    aria-label="게시물 삭제"
                    onClick={() => setConfirmingDelete(true)}
                  >
                    <Icon name="trash" size={15} />
                  </Button>
                </Tooltip>
              ) : null}
            </div>
          ) : null}
        </header>

        {post.title ? <h3 className="cowork-feed-title">{post.title}</h3> : null}

        <div className="cowork-feed-body cowork-msg-prose">
          <ChatMarkdown content={post.body} />
        </div>

        {post.media.length > 0 ? (
          <div className="cowork-feed-media-grid" data-count={post.media.length}>
            {post.media.map((item, idx) => (
              <a
                key={`${item.url}-${idx}`}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="cowork-feed-media-item"
              >
                <img src={item.url} alt={item.alt || "첨부 이미지"} loading="lazy" />
              </a>
            ))}
          </div>
        ) : null}

        {post.linkPreviews.length > 0 ? (
          <div className="cowork-feed-links">
            {post.linkPreviews.map((preview) => (
              <a
                key={preview.url}
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
                className="cowork-feed-link-card"
              >
                {preview.imageUrl ? (
                  <img
                    src={preview.imageUrl}
                    alt=""
                    className="cowork-feed-link-thumb"
                    loading="lazy"
                  />
                ) : null}
                <div className="cowork-feed-link-meta">
                  <span className="cowork-feed-link-host">
                    <Icon name="link" size={12} />
                    <span>{preview.siteName || preview.hostname}</span>
                    <Icon name="external-link" size={12} />
                  </span>
                  <span className="cowork-feed-link-title">{preview.title}</span>
                  {preview.description ? (
                    <span className="cowork-feed-link-desc">{preview.description}</span>
                  ) : null}
                </div>
              </a>
            ))}
          </div>
        ) : null}

        {post.entityRefs.length > 0 || post.tags.length > 0 ? (
          <div className="cowork-feed-chips">
            {post.entityRefs.map((entityKey) => (
              <Link
                key={entityKey}
                to="/ontology/$entityKey"
                params={{ entityKey }}
                className="cowork-feed-entity-chip"
              >
                <Icon name="layers" variant="duotone" size={13} />
                <span className="cowork-mono">{entityKey}</span>
              </Link>
            ))}
            {post.tags.map((tag) => (
              <span key={tag} className="cowork-feed-tag">
                #{tag}
              </span>
            ))}
          </div>
        ) : null}

        <footer className="cowork-feed-reactions" aria-label="이모지 반응">
          {REACTION_OPTIONS.map((option) => {
            const entry = reactionMap.get(option.emoji);
            const count = entry?.count ?? 0;
            const reactedByMe = entry?.reactedByMe ?? false;
            return (
              <button
                key={option.emoji}
                type="button"
                className="cowork-feed-reaction-btn"
                aria-pressed={reactedByMe}
                aria-label={`${option.label} (${count})`}
                title={option.label}
                onClick={() => onToggleReaction(post.id, option.emoji)}
              >
                <span aria-hidden="true">{option.glyph}</span>
                {count > 0 ? <span>{count}</span> : null}
              </button>
            );
          })}
        </footer>
      </article>

      {post.canDelete ? (
        <ConfirmAlertDialog
          id={`delete-feed-post-${post.id}`}
          open={confirmingDelete}
          title="게시물을 삭제할까요?"
          description="삭제한 게시물과 첨부된 반응 기록은 되돌릴 수 없습니다."
          confirmLabel="삭제"
          loading={busy}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            onDelete(post.id);
          }}
        />
      ) : null}
    </Card>
  );
}
