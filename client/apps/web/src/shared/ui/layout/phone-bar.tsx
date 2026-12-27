import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "@/shared/ui/icon";
import type { IconName } from "@/shared/config/icons";

interface PhoneBarProps {
  pathname: string;
  floating?: boolean;
  unreadNotificationCount?: number;
  brandingName: string;
  userDisplayName: string;
  userRoleLabel: string;
  userAvatarSrc: string;
  presenceLabel: string;
  presenceColor: string;
  isAdmin: boolean;
  pendingUpdatesCount?: number;
  onOpenSearch: () => void;
  onLogout: () => Promise<void> | void;
}

interface MobileLinkTabDef {
  id: "inbox" | "home" | "apps";
  to: "/inbox" | "/" | "/explore";
  label: string;
  icon: IconName;
  match: (pathname: string) => boolean;
}

const MOBILE_LINK_TABS: readonly MobileLinkTabDef[] = [
  {
    id: "inbox",
    to: "/inbox",
    label: "알림",
    icon: "bell",
    match: (p) => p === "/inbox" || p === "/notifications",
  },
  {
    id: "home",
    to: "/",
    label: "홈",
    icon: "home",
    match: (p) =>
      p === "/" ||
      p === "/messages" ||
      p.startsWith("/messages/") ||
      p === "/org" ||
      p.startsWith("/org/"),
  },
  {
    id: "apps",
    to: "/explore",
    label: "앱",
    icon: "widget-4",
    match: (p) =>
      p === "/explore" ||
      p.startsWith("/apps/") ||
      p === "/catalog" ||
      p.startsWith("/catalog/"),
  },
];

/**
 * UI v2 모바일 하단 플로팅 PhoneBar: `[ 알림 | 홈 | 앱 | 더보기 ]  ( 검색 )`.
 * - 진입 기본 경로는 `/`이므로 처음 열면 `홈` 탭이 활성 상태입니다.
 * - `더보기`를 누르면 하단 필 자리에서 위로 펼쳐지는 시트가 열립니다.
 */
export function PhoneBar({
  pathname,
  floating = true,
  unreadNotificationCount = 0,
  brandingName,
  userDisplayName,
  userRoleLabel,
  userAvatarSrc,
  presenceLabel,
  presenceColor,
  isAdmin,
  pendingUpdatesCount = 0,
  onOpenSearch,
  onLogout,
}: PhoneBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [trackedPathname, setTrackedPathname] = useState(pathname);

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
          onClick={() => setMoreOpen(false)}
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
            const showDot = tab.id === "inbox" && unreadNotificationCount > 0;
            return (
              <Link
                key={tab.id}
                to={tab.to}
                className="cowork-phone-tab"
                aria-current={active ? "page" : undefined}
                aria-label={
                  showDot
                    ? `${tab.label} (읽지 않음 ${unreadNotificationCount}건)`
                    : tab.label
                }
              >
                <span className="relative inline-flex" aria-hidden="true">
                  <Icon
                    name={tab.icon}
                    variant={active ? "duotone" : "linear"}
                    size={19}
                  />
                  {showDot ? (
                    <span className="absolute -top-[1px] -right-[2px] w-[6px] h-[6px] rounded-full bg-danger" />
                  ) : null}
                </span>
                <span className="text-[10.5px] leading-[13px] font-medium">
                  {tab.label}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            className="cowork-phone-tab"
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            data-active={moreOpen ? "true" : undefined}
            aria-label="더보기 메뉴"
            onClick={() => setMoreOpen((prev) => !prev)}
          >
            <span className="relative inline-flex" aria-hidden="true">
              <Icon
                name="menu-dots"
                variant={moreOpen ? "duotone" : "linear"}
                size={19}
              />
              {pendingUpdatesCount > 0 ? (
                <span className="absolute -top-[1px] -right-[2px] w-[6px] h-[6px] rounded-full bg-brand" />
              ) : null}
            </span>
            <span className="text-[10.5px] leading-[13px] font-medium">
              더보기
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
          <Icon name="search" size={21} />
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
              onClick={() => setMoreOpen(false)}
            >
              <span className="relative shrink-0">
                <img
                  src={userAvatarSrc}
                  alt=""
                  className="w-10 h-10 rounded-full object-cover bg-surface"
                />
                <span
                  className="absolute bottom-0 right-0 w-[10px] h-[10px] rounded-full border-2 border-[var(--hkui-sys-color-surface-default)]"
                  style={{ backgroundColor: presenceColor }}
                  aria-hidden="true"
                />
              </span>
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
                  onClick={() => setMoreOpen(false)}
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
                to="/catalog"
                className="cowork-phone-more-item"
                role="menuitem"
                onClick={() => setMoreOpen(false)}
              >
                <Icon
                  name="compass"
                  size={18}
                  className="text-quiet shrink-0"
                />
                <span className="flex-1 min-w-0 truncate">익스텐션 탐색</span>
                <Icon
                  name="chevron-right"
                  size={15}
                  className="text-quiet/75 shrink-0"
                />
              </Link>

              {pendingUpdatesCount > 0 ? (
                <Link
                  to="/account/updates"
                  className="cowork-phone-more-item"
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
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
