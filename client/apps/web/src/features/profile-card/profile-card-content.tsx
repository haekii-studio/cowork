import {
  Avatar,
  Badge,
  Button,
  Divider,
  Tooltip,
  useToast,
} from "@haekii-studio/ui-react";
import {
  resolveAvatarBgTint,
  resolveAvatarBorderTint,
  resolveBotAvatarSpec,
  resolveUserAvatarSpec,
} from "@/shared/ui/crew-avatars";
import { Icon } from "@/shared/ui/icon";
import type {
  ProfileCardAction,
  ProfileCardPresence,
  ProfileCardProfile,
} from "./types";

const STATUS_META: Readonly<
  Record<ProfileCardPresence, { label: string; dotVar: string }>
> = {
  online: {
    label: "온라인",
    dotVar: "var(--hkui-sys-color-success-fill-loud)",
  },
  active: {
    label: "활성",
    dotVar: "var(--hkui-sys-color-success-fill-loud)",
  },
  away: {
    label: "자리 비움",
    dotVar: "var(--hkui-sys-color-warning-fill-loud)",
  },
  invited: {
    label: "초대 대기",
    dotVar: "var(--hkui-sys-color-warning-fill-loud)",
  },
  dnd: {
    label: "방해 금지",
    dotVar: "var(--hkui-sys-color-danger-fill-loud)",
  },
  offline: {
    label: "오프라인",
    dotVar: "var(--hkui-sys-color-text-quiet)",
  },
  inactive: {
    label: "비활성",
    dotVar: "var(--hkui-sys-color-text-quiet)",
  },
};

function formatHandle(handle: string): string {
  const trimmed = handle.trim();
  if (!trimmed) return "";
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

export interface ProfileCardContentProps {
  profile: ProfileCardProfile;
  /** 모바일 시트 닫기 버튼 표시 여부 및 콜백 */
  onClose?: () => void;
  /** 하단 빠른 액션 버튼 목록 */
  actions?: ReadonlyArray<ProfileCardAction>;
  /** 1:1 대화 시작 단축 콜백 */
  onMessage?: () => void;
  messageLoading?: boolean;
  messageLabel?: string;
  /** 상세 프로필/관리 이동 경로 */
  profileHref?: string;
  /** 상세 프로필/관리 이동 콜백 */
  onViewProfile?: () => void;
  profileLabel?: string;
  /** 모바일 레이아웃 밀도 적용 */
  compactHeader?: boolean;
}

/**
 * 데스크톱 Popover 및 모바일 BottomSheet 내부에 공통 렌더링되는 프로필 카드 본문입니다.
 * Haekii UI 토큰·컴포넌트(Avatar, Badge, Button, Divider, Tooltip)와 Solar 아이콘만 사용합니다.
 */
export function ProfileCardContent({
  profile,
  onClose,
  actions,
  onMessage,
  messageLoading = false,
  messageLabel = "대화 시작",
  profileHref,
  onViewProfile,
  profileLabel = "프로필 보기",
  compactHeader = false,
}: ProfileCardContentProps) {
  const toast = useToast();
  const isAgent = profile.kind === "agent";

  const crewSpec = isAgent
    ? resolveBotAvatarSpec({
        seed: profile.id || profile.name,
        shape: profile.avatarShape,
        color: profile.avatarColor,
        style: profile.avatarStyle,
      })
    : resolveUserAvatarSpec({
        seed: profile.id || profile.name,
        member: profile.avatarShape,
        bgColor: profile.avatarColor,
        style: profile.avatarStyle,
      });

  const statusInfo = profile.status ? STATUS_META[profile.status] : null;
  const resolvedStatusLabel = profile.statusLabel ?? statusInfo?.label ?? null;
  const formattedHandle = profile.handle ? formatHandle(profile.handle) : "";
  const subtitle = formattedHandle || profile.title || "";

  const showInfoSection = Boolean(
    profile.description ||
      profile.email ||
      profile.teamLabel ||
      (profile.title && formattedHandle) ||
      (profile.meta && profile.meta.length > 0),
  );

  const resolvedActions: ProfileCardAction[] = [];
  if (onMessage && !profile.isSelf) {
    resolvedActions.push({
      id: "__message__",
      label: messageLabel,
      icon: "chat-round",
      color: "brand",
      variant: "accent",
      loading: messageLoading,
      onClick: onMessage,
    });
  }
  if (onViewProfile || profileHref) {
    resolvedActions.push({
      id: "__profile__",
      label: profileLabel,
      icon: isAgent ? "settings" : "user-id",
      color: "neutral",
      variant: resolvedActions.length > 0 ? "outlined" : "filled",
      href: onViewProfile ? undefined : profileHref,
      onClick: onViewProfile,
    });
  }
  if (actions && actions.length > 0) {
    resolvedActions.push(...actions);
  }

  const handleCopyEmail = () => {
    if (!profile.email) return;
    if (!navigator.clipboard?.writeText) {
      toast.show({ title: "클립보드 복사를 지원하지 않는 환경이에요.", color: "warning" });
      return;
    }
    void navigator.clipboard
      .writeText(profile.email)
      .then(() => {
        toast.show({ title: "이메일을 복사했어요.", color: "neutral" });
      })
      .catch(() => {
        toast.show({ title: "이메일을 복사하지 못했어요.", color: "danger" });
      });
  };

  const avatarArt =
    crewSpec.style === "pixel"
      ? "pixel"
      : crewSpec.style === "2d"
        ? "2d"
        : "3d";

  return (
    <div className="flex flex-col gap-3.5 text-normal">
      {/* 상단 프로필 헤더 */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <span className="relative inline-flex shrink-0">
            <Avatar
              src={profile.avatarUrl || undefined}
              name={profile.name}
              size={compactHeader ? "xl" : "l"}
              shape={isAgent ? "rounded" : "circle"}
              art={avatarArt}
              className="[&>.hkui-avatar-fallback]:flex [&>.hkui-avatar-fallback]:h-full [&>.hkui-avatar-fallback]:w-full [&>.hkui-avatar-fallback]:items-center [&>.hkui-avatar-fallback]:justify-center [&>.hkui-avatar-fallback]:leading-none"
              style={{
                backgroundColor: resolveAvatarBgTint(crewSpec.bgColor),
                border: `1px solid ${resolveAvatarBorderTint(crewSpec.bgColor)}`,
              }}
              fallback={
                <img
                  src={crewSpec.src}
                  alt=""
                  draggable={false}
                  style={
                    crewSpec.style === "pixel"
                      ? { imageRendering: "pixelated" }
                      : undefined
                  }
                  className={
                    isAgent
                      ? "block w-[78%] h-[78%] object-contain object-center select-none"
                      : "block w-[82%] h-[82%] object-contain object-center select-none"
                  }
                />
              }
            />
            {statusInfo ? (
              <span
                className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2"
                style={{
                  backgroundColor: statusInfo.dotVar,
                  borderColor: "var(--hkui-sys-color-surface-raised)",
                }}
                aria-hidden="true"
              />
            ) : null}
          </span>

          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <strong className="text-[15.5px] leading-5 font-semibold tracking-[-0.02em] text-normal truncate">
                {profile.name}
              </strong>
              {isAgent ? (
                <Tooltip content="워크스페이스 에이전트">
                  <Badge
                    size="xs"
                    shape="rounded"
                    color="neutral"
                    variant="filled"
                    aria-label="에이전트"
                  >
                    AI
                  </Badge>
                </Tooltip>
              ) : null}
              {profile.isSelf ? (
                <Badge size="xs" color="neutral" variant="outlined">
                  나
                </Badge>
              ) : null}
            </div>

            {subtitle ? (
              <span className="text-[12.5px] leading-4 text-quiet truncate">
                {subtitle}
              </span>
            ) : null}

            {(profile.roleLabel || (profile.badges && profile.badges.length > 0)) ? (
              <div className="flex items-center gap-1 flex-wrap pt-1">
                {profile.roleLabel ? (
                  <Badge
                    size="xs"
                    color={profile.roleColor ?? "neutral"}
                    variant="filled"
                  >
                    {profile.roleLabel}
                  </Badge>
                ) : null}
                {profile.badges?.map((badge) => (
                  <Badge
                    key={`${badge.label}-${badge.color ?? "neutral"}`}
                    size="xs"
                    color={badge.color ?? "neutral"}
                    variant="filled"
                  >
                    {badge.label}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {onClose ? (
          <Button
            type="button"
            variant="plain"
            color="neutral"
            size="xs"
            aria-label="프로필 카드 닫기"
            onClick={onClose}
            className="shrink-0"
          >
            <Icon name="close" size={16} />
          </Button>
        ) : null}
      </div>

      {/* 상태 표시 줄 */}
      {(resolvedStatusLabel || profile.statusMessage) ? (
        <div className="flex items-center gap-2 px-2.5 py-2 rounded-[var(--hkui-sys-radius-field)] bg-surface-lowered text-[12.5px] leading-4">
          {statusInfo ? (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: statusInfo.dotVar }}
              aria-hidden="true"
            />
          ) : null}
          <span className="font-medium text-normal shrink-0">
            {resolvedStatusLabel}
          </span>
          {profile.statusMessage ? (
            <span className="text-quiet truncate">{profile.statusMessage}</span>
          ) : null}
        </div>
      ) : null}

      {/* 소개 · 연락처 · 메타 정보 */}
      {showInfoSection ? (
        <>
          <Divider decorative />
          <div className="flex flex-col gap-2.5">
            {profile.description ? (
              <p className="m-0 text-[13px] leading-[1.55] text-quiet break-keep line-clamp-3">
                {profile.description}
              </p>
            ) : null}

            {(profile.email ||
              profile.teamLabel ||
              (profile.title && formattedHandle) ||
              (profile.meta && profile.meta.length > 0)) ? (
              <dl className="m-0 flex flex-col gap-2 text-[12.5px]">
                {profile.email ? (
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <dt className="inline-flex items-center gap-1.5 text-quiet shrink-0">
                      <Icon name="letter" size={14} />
                      <span className="sr-only">이메일</span>
                    </dt>
                    <dd className="m-0 flex items-center gap-1 min-w-0 flex-1 justify-between">
                      <span className="text-normal truncate font-mono text-[12px]">
                        {profile.email}
                      </span>
                      <Tooltip content="이메일 복사">
                        <Button
                          type="button"
                          variant="plain"
                          color="neutral"
                          size="xs"
                          aria-label="이메일 복사"
                          onClick={handleCopyEmail}
                          className="shrink-0"
                        >
                          <Icon name="copy" size={13} />
                        </Button>
                      </Tooltip>
                    </dd>
                  </div>
                ) : null}

                {profile.teamLabel ? (
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <dt className="inline-flex items-center gap-1.5 text-quiet shrink-0">
                      <Icon name={isAgent ? "cpu-bolt" : "users"} size={14} />
                      <span>{isAgent ? "실행" : "팀"}</span>
                    </dt>
                    <dd className="m-0 flex items-center gap-1.5 min-w-0">
                      <span className="text-normal truncate">{profile.teamLabel}</span>
                      {profile.teamSlug ? (
                        <Badge
                          size="xs"
                          shape="rounded"
                          color="neutral"
                          variant="filled"
                        >
                          @{profile.teamSlug}
                        </Badge>
                      ) : null}
                    </dd>
                  </div>
                ) : null}

                {profile.title && formattedHandle ? (
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <dt className="inline-flex items-center gap-1.5 text-quiet shrink-0">
                      <Icon name="user-id" size={14} />
                      <span>직함</span>
                    </dt>
                    <dd className="m-0 text-normal truncate">{profile.title}</dd>
                  </div>
                ) : null}

                {profile.meta?.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-2 min-w-0"
                  >
                    <dt className="inline-flex items-center gap-1.5 text-quiet shrink-0">
                      {item.icon ? <Icon name={item.icon} size={14} /> : null}
                      <span>{item.label}</span>
                    </dt>
                    <dd className="m-0 text-normal truncate">{item.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </>
      ) : null}

      {/* 하단 빠른 액션 */}
      {resolvedActions.length > 0 ? (
        <>
          <Divider decorative />
          <div className="flex items-center gap-2">
            {resolvedActions.map((action) => (
              <Button
                key={action.id}
                type="button"
                color={action.color ?? "neutral"}
                variant={action.variant ?? "filled"}
                size="s"
                loading={action.loading}
                disabled={action.disabled}
                href={action.href}
                start={action.icon ? <Icon name={action.icon} size={14} /> : undefined}
                onClick={() => {
                  action.onClick?.();
                  if (!action.href) {
                    onClose?.();
                  }
                }}
                className="flex-1 justify-center"
              >
                {action.label}
              </Button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
