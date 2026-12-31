import { Badge } from "@haekii-studio/ui-react";
import type { KnowledgeActorSummary, KnowledgeSourceChannel } from "@/shared/api/types";
import type { IconName } from "@/shared/config/icons";
import { Icon } from "@/shared/ui/icon";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { KNOWLEDGE_SOURCE_CHANNEL_LABELS } from "./knowledge-queries";

const CHANNEL_ICON: Record<KnowledgeSourceChannel, IconName> = {
  web: "globe",
  mcp: "code",
  assistant: "bot",
  system: "cpu-bolt",
};

const CHANNEL_COLOR: Record<KnowledgeSourceChannel, "neutral" | "brand" | "success" | "info"> = {
  web: "neutral",
  mcp: "brand",
  assistant: "success",
  system: "info",
};

export function KnowledgeChannelBadge({
  channel,
  size = "xs",
}: {
  channel?: KnowledgeSourceChannel | null;
  size?: "xs" | "s";
}) {
  if (!channel) return null;
  return (
    <Badge
      color={CHANNEL_COLOR[channel] ?? "neutral"}
      variant="filled"
      size={size}
      className="whitespace-nowrap shrink-0"
      start={<Icon name={CHANNEL_ICON[channel] ?? "globe"} size={11} aria-hidden="true" />}
    >
      {KNOWLEDGE_SOURCE_CHANNEL_LABELS[channel] ?? channel}
    </Badge>
  );
}

export function KnowledgeActorInline({
  actor,
  fallbackLabel = "시스템",
  avatarSize = 18,
}: {
  actor?: KnowledgeActorSummary | null;
  fallbackLabel?: string;
  avatarSize?: number;
}) {
  if (!actor) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-quiet min-w-0">
        <span
          className="rounded-full bg-surface-lowered text-quiet inline-flex items-center justify-center shrink-0"
          style={{ width: avatarSize, height: avatarSize }}
          aria-hidden="true"
        >
          <Icon name="cpu-bolt" size={Math.max(10, Math.round(avatarSize * 0.58))} />
        </span>
        <span className="truncate">{fallbackLabel}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-normal min-w-0">
      <UserAvatar
        seed={actor.id}
        name={actor.displayName}
        avatarUrl={actor.avatarUrl}
        avatarStyle={actor.avatarStyle}
        member={actor.avatarMember}
        bgColor={actor.avatarBgColor}
        size={avatarSize}
      />
      <span className="truncate" title={actor.displayName}>
        {actor.displayName}
      </span>
    </span>
  );
}

export function KnowledgeProvenanceMeta({
  actor,
  sourceChannel,
  avatarSize = 18,
  fallbackLabel = "시스템",
  nowrap = false,
}: {
  actor?: KnowledgeActorSummary | null;
  sourceChannel?: KnowledgeSourceChannel | null;
  avatarSize?: number;
  fallbackLabel?: string;
  nowrap?: boolean;
}) {
  return (
    <span
      className={
        nowrap
          ? "inline-flex items-center gap-1.5 min-w-0 max-w-full flex-nowrap overflow-hidden"
          : "inline-flex items-center gap-1.5 min-w-0 flex-wrap"
      }
    >
      <KnowledgeActorInline actor={actor} fallbackLabel={fallbackLabel} avatarSize={avatarSize} />
      <KnowledgeChannelBadge channel={sourceChannel} />
    </span>
  );
}
