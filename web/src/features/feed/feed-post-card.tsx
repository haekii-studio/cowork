import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Avatar, Badge, Button, Card, Tooltip } from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import type { FeedPostView, FeedReactionEmoji } from "@/shared/api/types";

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
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const avatarSrc = useMemo(
    () =>
      avatarPresetDataUri({
        style: post.authorAvatarStyle,
        seed: post.authorHandle || post.authorName,
      }),
    [post.authorAvatarStyle, post.authorHandle, post.authorName],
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

  return (
    <Card variant="outlined" size="m">
      <article className="den-feed-card">
        <header className="den-feed-card-head">
          <div className="den-feed-author">
            <Avatar
              src={avatarSrc}
              name={post.authorName}
              size="m"
              color={post.authorType === "agent" ? "brand" : "neutral"}
            />
            <div className="den-feed-author-meta">
              <div className="den-feed-author-line">
                <span className="den-feed-author-name">{post.authorName}</span>
                {post.authorBadge ? (
                  <Badge color={badgeColor} variant="filled" size="xs">
                    {post.authorBadge}
                  </Badge>
                ) : null}
                {post.postKind === "agent_report" ? (
                  <Badge
                    color="brand"
                    variant="outlined"
                    size="xs"
                    start={<Icon name="sparkles" variant="duotone" size={11} />}
                  >
                    에이전트 보고
                  </Badge>
                ) : null}
                {post.postKind === "announcement" ? (
                  <Badge
                    color="warning"
                    variant="outlined"
                    size="xs"
                    start={<Icon name="bell" variant="duotone" size={11} />}
                  >
                    공지
                  </Badge>
                ) : null}
                {post.postKind === "approval_notice" ? (
                  <Badge
                    color="success"
                    variant="outlined"
                    size="xs"
                    start={<Icon name="check-circle" variant="duotone" size={11} />}
                  >
                    승인 알림
                  </Badge>
                ) : null}
                {post.pinned ? (
                  <Badge
                    color="brand"
                    variant="filled-outlined"
                    size="xs"
                    start={<Icon name="bookmark" variant="duotone" size={11} />}
                  >
                    고정됨
                  </Badge>
                ) : null}
              </div>

              <div className="den-feed-subline">
                <span className="den-mono">{post.authorHandle}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={post.createdAt} title={new Date(post.createdAt).toLocaleString("ko-KR")}>
                  {formatRelativeTime(post.createdAt)}
                </time>
                {post.visibility === "project" ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <Badge
                      color="neutral"
                      variant="outlined"
                      size="xs"
                      start={<Icon name="folder" size={11} />}
                    >
                      {post.projectName ?? post.projectSlug ?? "프로젝트 한정"}
                    </Badge>
                  </>
                ) : null}
                {post.visibility === "admin_only" ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <Badge
                      color="danger"
                      variant="outlined"
                      size="xs"
                      start={<Icon name="lock" size={11} />}
                    >
                      운영자 전용
                    </Badge>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {post.canPin || post.canDelete ? (
            <div className="den-feed-actions">
              {post.canPin ? (
                <Tooltip content={post.pinned ? "상단 고정 해제" : "상단 고정"}>
                  <Button
                    variant="plain"
                    size="xs"
                    disabled={busy}
                    aria-label={post.pinned ? "상단 고정 해제" : "상단 고정"}
                    onClick={() => onTogglePin(post.id, !post.pinned)}
                  >
                    <Icon name="bookmark" variant={post.pinned ? "solid" : "linear"} size={15} />
                  </Button>
                </Tooltip>
              ) : null}

              {post.canDelete ? (
                confirmingDelete ? (
                  <>
                    <Button
                      variant="accent"
                      color="danger"
                      size="xs"
                      disabled={busy}
                      onClick={() => {
                        setConfirmingDelete(false);
                        onDelete(post.id);
                      }}
                    >
                      삭제
                    </Button>
                    <Button
                      variant="plain"
                      size="xs"
                      disabled={busy}
                      onClick={() => setConfirmingDelete(false)}
                    >
                      취소
                    </Button>
                  </>
                ) : (
                  <Tooltip content="게시물 삭제">
                    <Button
                      variant="plain"
                      size="xs"
                      disabled={busy}
                      aria-label="게시물 삭제"
                      onClick={() => setConfirmingDelete(true)}
                    >
                      <Icon name="trash" size={15} />
                    </Button>
                  </Tooltip>
                )
              ) : null}
            </div>
          ) : null}
        </header>

        {post.title ? <h3 className="den-feed-title">{post.title}</h3> : null}

        <p className="den-feed-body">{post.body}</p>

        {post.media.length > 0 ? (
          <div className="den-feed-media-grid" data-count={post.media.length}>
            {post.media.map((item, idx) => (
              <a
                key={`${item.url}-${idx}`}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="den-feed-media-item"
              >
                <img src={item.url} alt={item.alt || "첨부 이미지"} loading="lazy" />
              </a>
            ))}
          </div>
        ) : null}

        {post.linkPreviews.length > 0 ? (
          <div className="den-feed-links">
            {post.linkPreviews.map((preview) => (
              <a
                key={preview.url}
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
                className="den-feed-link-card"
              >
                {preview.imageUrl ? (
                  <img
                    src={preview.imageUrl}
                    alt=""
                    className="den-feed-link-thumb"
                    loading="lazy"
                  />
                ) : null}
                <div className="den-feed-link-meta">
                  <span className="den-feed-link-host">
                    <Icon name="link" size={12} />
                    <span>{preview.siteName || preview.hostname}</span>
                    <Icon name="external-link" size={12} />
                  </span>
                  <span className="den-feed-link-title">{preview.title}</span>
                  {preview.description ? (
                    <span className="den-feed-link-desc">{preview.description}</span>
                  ) : null}
                </div>
              </a>
            ))}
          </div>
        ) : null}

        {post.entityRefs.length > 0 || post.tags.length > 0 ? (
          <div className="den-feed-chips">
            {post.entityRefs.map((entityKey) => (
              <Link
                key={entityKey}
                to="/ontology/$entityKey"
                params={{ entityKey }}
                className="den-feed-entity-chip"
              >
                <Icon name="layers" variant="duotone" size={13} />
                <span className="den-mono">{entityKey}</span>
              </Link>
            ))}
            {post.tags.map((tag) => (
              <span key={tag} className="den-feed-tag">
                #{tag}
              </span>
            ))}
          </div>
        ) : null}

        <footer className="den-feed-reactions" aria-label="이모지 반응">
          {REACTION_OPTIONS.map((option) => {
            const entry = reactionMap.get(option.emoji);
            const count = entry?.count ?? 0;
            const reactedByMe = entry?.reactedByMe ?? false;
            return (
              <button
                key={option.emoji}
                type="button"
                className="den-feed-reaction-btn"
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
    </Card>
  );
}
