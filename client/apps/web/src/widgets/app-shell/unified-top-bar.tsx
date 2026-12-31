import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  HostSwitcherMenuSection,
  getBackgroundUnreadTotal,
  useHostCatalogState,
} from "@/features/hosts";
import {
  getPendingUpdateSummary,
  installAppUpdate,
  useDesktopUpdaterState,
} from "@/features/updater";
import { useCoworkTheme } from "@/shared/model/theme-store";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { AppSummaryView, PublicBrandingView } from "@/shared/api/types";
import { useSafeBack } from "@/shared/platform/pwa-navigation";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";
import {
  CoworkBrandMark,
  LeftSidebarIcon,
  RightPanelIcon,
} from "@/shared/ui/shell-icons";
import type {
  WorkspaceTopbarCrumb,
  WorkspaceTopbarMeta,
} from "@/shared/ui/layout/workspace-shell-context";

interface UnifiedTopBarProps {
  branding: PublicBrandingView;
  pathname: string;
  apps: readonly AppSummaryView[];
  activeAppSlug: string | null;
  sidebarOpen: boolean;
  sidebarWidth: number;
  inboxOpen: boolean;
  isAdmin: boolean;
  topbarMeta: WorkspaceTopbarMeta | null;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onToggleInbox: () => void;
  onLogout: () => Promise<void>;
}

/**
 * UI v2 신규 40px 상단 통합 바 (SH-1 Inset · SH-2 Flat 기준).
 * - 좌측: 로고 ⌄(워크스페이스/호스트 전환) · ◧(사이드바 토글) · ← → · 🔍(빠른 검색)
 * - 중앙: 현재 화면 브레드크럼 (컨텍스트 등록 우선, 미등록 시 경로 기반 자동 계산)
 * - 우측: (Electron 업데이트 배지) · solid 세로 ⋮ · ◨(우측 보조 패널/받은함 토글)
 */
export function UnifiedTopBar({
  branding,
  pathname,
  apps,
  activeAppSlug,
  sidebarOpen,
  sidebarWidth,
  inboxOpen,
  isAdmin,
  topbarMeta,
  onToggleSidebar,
  onOpenSearch,
  onToggleInbox,
  onLogout,
}: UnifiedTopBarProps) {
  const desktop = isDesktopRuntime();
  const handleBack = useSafeBack("/");
  const { layout, setLayout } = useCoworkTheme();
  const { catalog, backgroundState } = useHostCatalogState();
  const updaterSnapshot = useDesktopUpdaterState();
  const pendingUpdates = getPendingUpdateSummary(updaterSnapshot);
  const bgUnreadTotal = getBackgroundUnreadTotal(backgroundState, catalog.activeConnectionId);

  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const wsMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!wsMenuOpen && !moreMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (wsMenuOpen && wsMenuRef.current && !wsMenuRef.current.contains(target)) {
        setWsMenuOpen(false);
      }
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setWsMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [wsMenuOpen, moreMenuOpen]);

  const isBuilderRoute = pathname === "/builder" || pathname.startsWith("/builder/");

  const crumbs = useMemo<readonly WorkspaceTopbarCrumb[]>(() => {
    if (topbarMeta?.crumbs && topbarMeta.crumbs.length > 0) {
      return topbarMeta.crumbs;
    }
    const baseLabel = branding.name || "Cowork";
    if (activeAppSlug) {
      const app = apps.find((item) => item.slug === activeAppSlug);
      return [
        { label: "플러그인", to: "/plugins" },
        { label: app?.title ?? activeAppSlug },
      ];
    }
    if (pathname === "/builder" || pathname === "/builder/") {
      return [{ label: "에이전틱 빌더", to: "/builder" }, { label: "홈" }];
    }
    if (pathname === "/builder/plugins" || pathname === "/builder/plugins/") {
      return [{ label: "에이전틱 빌더", to: "/builder" }, { label: "내 플러그인" }];
    }
    if (pathname.startsWith("/builder/plugins/")) {
      return [{ label: "내 플러그인", to: "/builder/plugins" }, { label: "상세 설정" }];
    }
    if (pathname === "/builder/tester" || pathname.startsWith("/builder/tester/")) {
      return [{ label: "에이전틱 빌더", to: "/builder" }, { label: "연결 테스트" }];
    }
    if (pathname === "/builder/docs" || pathname.startsWith("/builder/docs/")) {
      return [
        { label: "가이드", to: "/builder/docs/local-agents" },
        { label: "로컬 에이전트 연결" },
      ];
    }
    if (pathname === "/calendar" || pathname.startsWith("/calendar/")) {
      return [{ label: baseLabel, to: "/" }, { label: "캘린더" }];
    }
    if (pathname === "/org" || pathname.startsWith("/org/")) {
      return [{ label: baseLabel, to: "/" }, { label: "멤버" }];
    }
    if (pathname === "/plugins") {
      return [{ label: baseLabel, to: "/" }, { label: "플러그인" }];
    }
    if (pathname.startsWith("/plugins/")) {
      return [{ label: "플러그인", to: "/plugins" }, { label: "상세" }];
    }
    if (pathname === "/inbox") {
      return [{ label: baseLabel, to: "/" }, { label: "알림" }];
    }
    if (pathname === "/search") {
      return [{ label: baseLabel, to: "/" }, { label: "검색" }];
    }
    if (
      pathname === "/knowledge" ||
      pathname.startsWith("/knowledge/") ||
      pathname === "/ontology" ||
      pathname.startsWith("/ontology/")
    ) {
      return [{ label: baseLabel, to: "/" }, { label: "지식베이스" }];
    }
    return [{ label: baseLabel, to: "/" }, { label: "대화" }];
  }, [topbarMeta, branding.name, activeAppSlug, apps, pathname]);

  const rightPanelActive = topbarMeta?.onToggleRightPanel
    ? Boolean(topbarMeta.rightPanelOpen)
    : inboxOpen;
  const rightPanelLabel = topbarMeta?.rightPanelLabel ?? "우측 패널 토글";

  const handleRightPanelClick = () => {
    if (topbarMeta?.onToggleRightPanel) {
      topbarMeta.onToggleRightPanel();
      return;
    }
    onToggleInbox();
  };

  const handleMoreClick = () => {
    if (topbarMeta?.onOpenMore) {
      topbarMeta.onOpenMore();
      return;
    }
    setMoreMenuOpen((prev) => !prev);
  };

  return (
    <header
      className="cowork-topbar"
      data-desktop-drag={desktop ? "true" : undefined}
      data-sidebar-open={sidebarOpen ? "true" : "false"}
      aria-label="상단 통합 내비게이션 바"
    >
      {/* 좌측: 로고 드롭다운 + 사이드바 토글 + 히스토리 + 빠른 검색 */}
      <div
        className="cowork-topbar-left"
        style={sidebarOpen ? { width: `${sidebarWidth}px` } : undefined}
      >
        <div ref={wsMenuRef} className="relative min-w-0">
          <button
            type="button"
            className="cowork-topbar-brand-btn"
            aria-expanded={wsMenuOpen}
            aria-haspopup="menu"
            onClick={() => setWsMenuOpen((prev) => !prev)}
          >
            {branding.hasCustomLogo ? (
              <img
                src={resolveHostAssetUrl(branding.logoUrl)}
                alt=""
                className="w-4 h-4 rounded-[4px] object-contain shrink-0"
              />
            ) : (
              <CoworkBrandMark size={16} className="text-normal" />
            )}
            <span className="text-[13px] font-medium leading-[18px] text-normal truncate">
              {isBuilderRoute ? "Cowork 빌더" : branding.name || "Cowork"}
            </span>
            {bgUnreadTotal > 0 ? (
              <span
                className="min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums shrink-0"
                aria-label={`다른 서버 미읽음 알림 ${bgUnreadTotal}건`}
              >
                {bgUnreadTotal > 99 ? "99+" : bgUnreadTotal}
              </span>
            ) : null}
            <Icon name="chevron-down" size={13} className="text-quiet shrink-0" />
          </button>

          {wsMenuOpen ? (
            <div
              className="cowork-menu-popover absolute left-0 top-9 z-50 min-w-[232px] w-[min(280px,80vw)]"
              role="menu"
              aria-label="워크스페이스 메뉴"
            >
              <HostSwitcherMenuSection onClose={() => setWsMenuOpen(false)} />
              <Link
                to="/account"
                className="cowork-menu-item"
                role="menuitem"
                onClick={() => setWsMenuOpen(false)}
              >
                <Icon name="user-id" size={15} className="text-quiet" />
                <span>내 계정 설정</span>
              </Link>
              {isAdmin ? (
                <Link
                  to="/admin/branding"
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setWsMenuOpen(false)}
                >
                  <Icon name="shield-lock" size={15} className="text-quiet" />
                  <span>워크스페이스 관리</span>
                </Link>
              ) : null}
              <Link
                to="/plugins"
                className="cowork-menu-item"
                role="menuitem"
                onClick={() => setWsMenuOpen(false)}
              >
                <Icon name="widget-4" size={15} className="text-quiet" />
                <span>플러그인</span>
              </Link>
              {isBuilderRoute ? (
                <Link
                  to="/"
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setWsMenuOpen(false)}
                >
                  <Icon name="arrow-left" size={15} className="text-quiet" />
                  <span>워크스페이스로</span>
                </Link>
              ) : (
                <Link
                  to="/builder"
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setWsMenuOpen(false)}
                >
                  <Icon name="layers" size={15} className="text-quiet" />
                  <span>에이전틱 빌더</span>
                </Link>
              )}
              {pendingUpdates.total > 0 ? (
                <Link
                  to="/account/updates"
                  className="cowork-menu-item justify-between"
                  role="menuitem"
                  onClick={() => setWsMenuOpen(false)}
                >
                  <span className="inline-flex items-center gap-2">
                    <Icon name="download" size={15} className="text-quiet" />
                    <span>업데이트 가능</span>
                  </span>
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums">
                    {pendingUpdates.total}
                  </span>
                </Link>
              ) : null}
              <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" />
              <button
                type="button"
                className="cowork-menu-item"
                data-danger=""
                role="menuitem"
                onClick={() => {
                  setWsMenuOpen(false);
                  void onLogout();
                }}
              >
                <Icon name="logout" size={15} />
                <span>로그아웃</span>
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            className="cowork-topbar-icon-btn"
            data-active={sidebarOpen ? "true" : undefined}
            aria-label={sidebarOpen ? "좌측 사이드바 접기" : "좌측 사이드바 열기"}
            aria-pressed={sidebarOpen}
            title={sidebarOpen ? "사이드바 접기 ([)" : "사이드바 열기 ([)"}
            onClick={onToggleSidebar}
          >
            <LeftSidebarIcon size={15} />
          </button>
          <button
            type="button"
            className="cowork-topbar-icon-btn"
            aria-label="뒤로"
            title="뒤로"
            onClick={handleBack}
          >
            <Icon name="chevron-left" size={15} />
          </button>
          <button
            type="button"
            className="cowork-topbar-icon-btn"
            aria-label="앞으로"
            title="앞으로"
            onClick={() => window.history.forward()}
          >
            <Icon name="chevron-right" size={15} />
          </button>
          <button
            type="button"
            className="cowork-topbar-icon-btn"
            aria-label="빠른 검색"
            title="빠른 검색 (Ctrl+K)"
            onClick={onOpenSearch}
          >
            <Icon name="search" size={14} />
          </button>
        </div>
      </div>

      {/* 중앙: 브레드크럼 */}
      <div className="cowork-topbar-center">
        <nav aria-label="현재 위치" className="flex items-center gap-1.5 min-w-0 max-w-full">
          {crumbs.map((crumb, idx) => {
            const isLast = idx === crumbs.length - 1;
            return (
              <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1.5 min-w-0">
                {idx > 0 ? (
                  <span className="text-quiet/60 text-[12px] shrink-0" aria-hidden="true">
                    /
                  </span>
                ) : null}
                {crumb.to && !isLast ? (
                  <Link
                    to={crumb.to as never}
                    className="text-[13px] font-medium leading-[18px] text-quiet hover:text-normal truncate transition-colors"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    className={`text-[13px] font-medium leading-[18px] truncate ${
                      isLast ? "text-normal" : "text-quiet"
                    }`}
                  >
                    {crumb.label}
                  </span>
                )}
              </span>
            );
          })}
        </nav>
      </div>

      {/* 우측: (데스크톱 업데이트 배지) + solid ⋮ + ◨ 우측 패널 토글 */}
      <div className="cowork-topbar-right">
        {desktop && pendingUpdates.appDownloaded ? (
          <button
            type="button"
            className="cowork-desktop-titlebar-badge mr-1"
            onClick={() => void installAppUpdate()}
          >
            <Icon name="download" size={12} />
            <span>재시작하여 설치</span>
          </button>
        ) : desktop && pendingUpdates.total > 0 ? (
          <Link to="/account/updates" className="cowork-desktop-titlebar-badge mr-1">
            <Icon name="download" size={12} />
            <span>업데이트 {pendingUpdates.total}</span>
          </Link>
        ) : null}

        <div ref={moreMenuRef} className="relative">
          <button
            type="button"
            className="cowork-topbar-icon-btn"
            aria-label={topbarMeta?.moreLabel ?? "더보기"}
            aria-haspopup={topbarMeta?.onOpenMore ? undefined : "menu"}
            aria-expanded={topbarMeta?.onOpenMore ? undefined : moreMenuOpen}
            title={topbarMeta?.moreLabel ?? "더보기"}
            onClick={handleMoreClick}
          >
            <Icon name="menu-dots-vertical" variant="solid" size={15} />
          </button>

          {moreMenuOpen && !topbarMeta?.onOpenMore ? (
            <div
              className="cowork-menu-popover absolute right-0 top-9 z-50 min-w-[196px]"
              role="menu"
              aria-label="빠른 설정 메뉴"
            >
              <button
                type="button"
                className="cowork-menu-item justify-between"
                role="menuitem"
                onClick={() => {
                  setLayout(layout === "inset" ? "flat" : "inset");
                  setMoreMenuOpen(false);
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon name="layers" size={15} className="text-quiet" />
                  <span>{layout === "inset" ? "Flat 레이아웃으로" : "Inset 레이아웃으로"}</span>
                </span>
              </button>
              <Link
                to="/account/display"
                className="cowork-menu-item"
                role="menuitem"
                onClick={() => setMoreMenuOpen(false)}
              >
                <Icon name="palette" size={15} className="text-quiet" />
                <span>화면 설정</span>
              </Link>
              <Link
                to="/account"
                className="cowork-menu-item"
                role="menuitem"
                onClick={() => setMoreMenuOpen(false)}
              >
                <Icon name="settings" size={15} className="text-quiet" />
                <span>내 계정 설정</span>
              </Link>
              {isAdmin ? (
                <Link
                  to="/admin/branding"
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setMoreMenuOpen(false)}
                >
                  <Icon name="shield-lock" size={15} className="text-quiet" />
                  <span>워크스페이스 관리</span>
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="cowork-topbar-icon-btn"
          data-active={rightPanelActive ? "true" : undefined}
          aria-label={rightPanelLabel}
          aria-pressed={rightPanelActive}
          title={rightPanelLabel}
          onClick={handleRightPanelClick}
        >
          <RightPanelIcon size={15} />
        </button>
      </div>
    </header>
  );
}
