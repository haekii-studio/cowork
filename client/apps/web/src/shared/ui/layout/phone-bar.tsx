import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { usePwaInstallState } from "@/shared/platform/pwa-install-store";
import { useOverlayBackClose, suppressNextOverlayBack } from "@/shared/platform/overlay-back-stack";
import { Icon } from "@/shared/ui/icon";
import { PluginGridIcon } from "@/shared/ui/shell-icons";
import { UserAvatar } from "@/shared/ui/user-avatar";
import type { IconName } from "@/shared/config/icons";

interface PhoneBarProps {
  pathname: string;
  floating?: boolean;
  unreadNotificationCount?: number;
  brandingName: string;
  userId: string;
  userDisplayName: string;
  userRoleLabel: string;
  userAvatarMember?: string | null;
  userAvatarStyle?: string | null;
  userAvatarBgColor?: string | null;
  userAvatarUrl?: string | null;
  userAvatarDominantColor?: string | null;
  presenceLabel: string;
  presenceColor: string;
  isAdmin: boolean;
  pendingUpdatesCount?: number;
  onOpenSearch: () => void;
  onLogout: () => Promise<void> | void;
}

interface MobileLinkTabDef {
  id: "home" | "inbox" | "plugins";
  to: "/" | "/inbox" | "/plugins";
  label: string;
  icon?: IconName;
  match: (pathname: string) => boolean;
}

const MOBILE_LINK_TABS: readonly MobileLinkTabDef[] = [
  {
    id: "home",
    to: "/",
    label: "홈",
    icon: "home",
    match: (p) =>
      p === "/" ||
      p === "/messages" ||
      p.startsWith("/messages/") ||
      p === "/calendar" ||
      p.startsWith("/calendar/") ||
      p === "/org" ||
      p.startsWith("/org/"),
  },
  {
    id: "inbox",
    to: "/inbox",
    label: "알림",
    icon: "bell",
    match: (p) => p === "/inbox",
  },
  {
    id: "plugins",
    to: "/plugins",
    label: "플러그인",
    match: (p) =>
      p === "/plugins" ||
      p.startsWith("/plugins/") ||
      p.startsWith("/apps/") ||
      p === "/builder" ||
      p.startsWith("/builder/"),
  },
];

/**
 * UI v2 모바일 하단 플로팅 PhoneBar (SH-3, 56px Flat 기준):
 * `[ 홈 | 알림 | 플러그인 | 30px 프로필 아바타+초록점 ]  ( 검색 )`.
 */
export function PhoneBar({
  pathname,
  floating = true,
  unreadNotificationCount = 0,
  brandingName,
  userId,
  userDisplayName,
  userRoleLabel,
  userAvatarMember,
  userAvatarStyle,
  userAvatarBgColor,
  userAvatarUrl,
  userAvatarDominantColor,
  presenceLabel,
  presenceColor,
  isAdmin,
  pendingUpdatesCount = 0,
  onOpenSearch,
  onLogout,
}: PhoneBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [trackedPathname, setTrackedPathname] = useState(pathname);
  useOverlayBackClose(moreOpen, () => setMoreOpen(false));
  const installState = usePwaInstallState();
  const showInstallLink = !installState.desktop && !installState.standalone;
  const installMenuLabel = installState.installedInBrowser
    ? "앱에서 열기 안내"
    : "앱으로 설치";

  if (trackedPathname !== pathname) {
    setTrackedPathname(pathname);
    if (moreOpen) {
      setMoreOpen(false);
    }
  }

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  if (!floating) {
    return null;
  }

  return (
    <div className="cowork-phone-bar-wrap" data-hkui-transition-pin="bar">
      {moreOpen ? (
        <button
          type="button"
          className="cowork-phone-more-backdrop"
          aria-label="더보기 메뉴 닫기"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setMoreOpen(false);
          }}
        />
      ) : null}

      <div className="cowork-phone-bar-row">
        <nav
          className="cowork-phone-pill"
          data-hidden={moreOpen ? "" : undefined}
          aria-label="모바일 하단 내비게이션"
        >
          {MOBILE_LINK_TABS.map((tab) => {
            const active = tab.match(pathname);
            const showBadge = tab.id === "inbox" && unreadNotificationCount > 0;
            return (
              <Link
                key={tab.id}
                to={tab.to}
                className="cowork-phone-tab"
                aria-current={active ? "page" : undefined}
                aria-label={
                  showBadge
                    ? `${tab.label} (읽지 않음 ${unreadNotificationCount}건)`
                    : tab.label
                }
              >
                <span className="relative inline-flex" aria-hidden="true">
                  {tab.id === "plugins" ? (
                    <PluginGridIcon size={17} />
                  ) : (
                    <Icon
                      name={tab.icon ?? "chat"}
                      variant={active ? "duotone" : "linear"}
                      size={18}
                    />
                  )}
                  {showBadge ? (
                    <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-brand text-brand-on-loud text-[9.5px] font-medium leading-none inline-flex items-center justify-center tabular-nums">
                      {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                    </span>
                  ) : null}
                </span>
                <span className="text-[11.5px] leading-[14px] font-medium">
                  {tab.label}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            className="cowork-phone-tab cowork-phone-profile-tab"
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            data-active={moreOpen ? "true" : undefined}
            aria-label={`${userDisplayName} 프로필 및 더보기 메뉴`}
            onClick={() => setMoreOpen((prev) => !prev)}
          >
            <span className="cowork-phone-profile-ring" aria-hidden="true">
              <UserAvatar
                seed={userId}
                member={userAvatarMember}
                avatarStyle={userAvatarStyle}
                bgColor={userAvatarBgColor}
                avatarUrl={userAvatarUrl}
                dominantColor={userAvatarDominantColor}
                size={30}
                presenceColor={presenceColor}
                presenceBorderColor="var(--hkui-sys-color-surface-default)"
              />
              {pendingUpdatesCount > 0 ? (
                <span className="absolute -top-[1px] -right-[1px] w-[7px] h-[7px] rounded-full bg-brand ring-2 ring-[var(--hkui-sys-color-surface-default)]" />
              ) : null}
            </span>
          </button>
        </nav>

        <button
          type="button"
          className="cowork-phone-search-btn"
          data-hidden={moreOpen ? "" : undefined}
          aria-label="통합 검색"
          onClick={onOpenSearch}
        >
          <Icon name="search" size={20} />
        </button>

        {moreOpen ? (
          <div
            className="cowork-phone-more-sheet"
            role="dialog"
            aria-label="더보기 메뉴"
          >
            <Link
              to="/account"
              className="cowork-phone-more-profile"
              onClick={() => {
                if (pathname !== "/account") suppressNextOverlayBack();
                setMoreOpen(false);
              }}
            >
              <UserAvatar
                seed={userId}
                member={userAvatarMember}
                avatarStyle={userAvatarStyle}
                bgColor={userAvatarBgColor}
                avatarUrl={userAvatarUrl}
                dominantColor={userAvatarDominantColor}
                size={40}
                presenceColor={presenceColor}
                presenceBorderColor="var(--hkui-sys-color-surface-default)"
              />
              <span className="min-w-0 flex-1 flex flex-col">
                <span className="text-[14.5px] leading-5 font-semibold text-normal truncate">
                  {userDisplayName}
                </span>
                <span className="text-[12px] leading-4 text-quiet truncate">
                  {presenceLabel} · {userRoleLabel}
                </span>
              </span>
              <span className="inline-flex items-center gap-0.5 text-[12px] font-medium text-quiet shrink-0">
                <span>내 설정</span>
                <Icon name="chevron-right" size={14} />
              </span>
            </Link>

            <div className="cowork-phone-more-divider" role="separator" />

            <div className="flex flex-col gap-0.5" role="menu">
              {isAdmin ? (
                <Link
                  to="/admin"
                  className="cowork-phone-more-item"
                  role="menuitem"
                  onClick={() => {
                    if (pathname !== "/admin") suppressNextOverlayBack();
                    setMoreOpen(false);
                  }}
                >
                  <Icon
                    name="shield-lock"
                    size={18}
                    className="text-quiet shrink-0"
                  />
                  <span className="flex-1 min-w-0 truncate">워크스페이스 관리</span>
                  <Icon
                    name="chevron-right"
                    size={15}
                    className="text-quiet/75 shrink-0"
                  />
                </Link>
              ) : null}

              <Link
                to="/plugins"
                className="cowork-phone-more-item"
                role="menuitem"
                onClick={() => {
                  if (pathname !== "/plugins") suppressNextOverlayBack();
                  setMoreOpen(false);
                }}
              >
                <Icon
                  name="widget-4"
                  size={18}
                  className="text-quiet shrink-0"
                />
                <span className="flex-1 min-w-0 truncate">플러그인</span>
                <Icon
                  name="chevron-right"
                  size={15}
                  className="text-quiet/75 shrink-0"
                />
              </Link>

              <Link
                to="/builder"
                className="cowork-phone-more-item"
                role="menuitem"
                onClick={() => {
                  if (pathname !== "/builder") suppressNextOverlayBack();
                  setMoreOpen(false);
                }}
              >
                <Icon
                  name="layers"
                  size={18}
                  className="text-quiet shrink-0"
                />
                <span className="flex-1 min-w-0 truncate">에이전틱 빌더</span>
                <Icon
                  name="chevron-right"
                  size={15}
                  className="text-quiet/75 shrink-0"
                />
              </Link>

              {showInstallLink ? (
                <Link
                  to="/install"
                  className="cowork-phone-more-item"
                  role="menuitem"
                  onClick={() => {
                    if (pathname !== "/install") suppressNextOverlayBack();
                    setMoreOpen(false);
                  }}
                >
                  <Icon
                    name="smartphone"
                    size={18}
                    className="text-quiet shrink-0"
                  />
                  <span className="flex-1 min-w-0 truncate">{installMenuLabel}</span>
                  <Icon
                    name="chevron-right"
                    size={15}
                    className="text-quiet/75 shrink-0"
                  />
                </Link>
              ) : null}

              {pendingUpdatesCount > 0 ? (
                <Link
                  to="/account/updates"
                  className="cowork-phone-more-item"
                  role="menuitem"
                  onClick={() => {
                    if (pathname !== "/account/updates") suppressNextOverlayBack();
                    setMoreOpen(false);
                  }}
                >
                  <Icon
                    name="download"
                    size={18}
                    className="text-quiet shrink-0"
                  />
                  <span className="flex-1 min-w-0 truncate">업데이트 가능</span>
                  <span className="min-w-[20px] h-[18px] px-1.5 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums shrink-0">
                    {pendingUpdatesCount}
                  </span>
                </Link>
              ) : null}

              <button
                type="button"
                className="cowork-phone-more-item"
                data-danger=""
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  void onLogout();
                }}
              >
                <Icon name="logout" size={18} className="shrink-0" />
                <span className="flex-1 min-w-0 truncate text-left">로그아웃</span>
              </button>
            </div>

            <div className="cowork-phone-more-foot">
              <span className="text-[12px] font-medium text-quiet truncate pl-1.5">
                {brandingName}
              </span>
              <button
                type="button"
                className="cowork-phone-more-close"
                onClick={() => setMoreOpen(false)}
              >
                <Icon name="close" size={14} />
                <span>닫기</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
