import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Divider,
  Popover,
  SidebarNavigation,
  SidebarNavigationGroup,
  SidebarNavigationItem,
  Tooltip,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { UserView } from "@/shared/api/types";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { HkIcon } from "@/shared/ui/hk-icon";
import { CommandSearchModal } from "./command-search-modal";
import {
  ACCOUNT_NAV_ITEMS,
  ADMIN_NAV_ITEMS,
  WORKSPACE_NAV_ITEMS,
  getSpaceTitle,
  isNavItemActive,
  spaceOf,
  type NavItem,
} from "./nav";
import { PageChromeProvider } from "./page-chrome";
import { PhoneBar } from "./phone-bar";

interface AppShellProps {
  user: UserView;
  children: ReactNode;
}

const SIDEBAR_WIDTH_KEY = "den:shell:sidebar-width";
const SIDEBAR_COLLAPSED_KEY = "den:shell:sidebar-collapsed";
const DEFAULT_SIDEBAR_WIDTH = 248;
const MIN_SIDEBAR_WIDTH = 212;
const MAX_SIDEBAR_WIDTH = 340;
const ME_POPOVER_ID = "den-me-popover";
const AI_POPOVER_ID = "den-ai-phase2-popover";

function readSidebarWidth(): number {
  const raw = Number.parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY) ?? "", 10);
  if (!Number.isFinite(raw)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, raw));
}

function readSidebarCollapsed(): boolean {
  return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
}

function closePopover(id: string): void {
  const el = document.getElementById(id) as (HTMLElement & { hidePopover?: () => void }) | null;
  el?.hidePopover?.();
}

export function AppShell({ user, children }: AppShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { layout, avatarStyle } = useDenTheme();

  const [sidebarWidth, setSidebarWidth] = useState<number>(readSidebarWidth);
  const [collapsed, setCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [dragging, setDragging] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const isAdmin = isAdminRole(user.role);
  const space = spaceOf(pathname);
  const avatarSrc = useMemo(
    () => avatarPresetDataUri({ style: avatarStyle, seed: user.email }),
    [avatarStyle, user.email],
  );

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      return next;
    });
  }, []);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (key === "b") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        e.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleCollapsed]);

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (collapsed) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    setDragging(true);

    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + (moveEvent.clientX - startX)),
      );
      setSidebarWidth(next);
    };

    const onUp = (upEvent: PointerEvent) => {
      const finalWidth = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + (upEvent.clientX - startX)),
      );
      setSidebarWidth(finalWidth);
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(finalWidth));
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleLogout = useCallback(async () => {
    closePopover(ME_POPOVER_ID);
    await denApi.auth.logout();
    queryClient.removeQueries({ queryKey: denQueryKeys.me });
    toast.show({ title: "로그아웃했습니다.", color: "neutral" });
    await navigate({ to: "/login" });
  }, [navigate, queryClient, toast]);

  const renderNavItems = (items: readonly NavItem[]) =>
    items.map((item) => {
      const active = isNavItemActive(pathname, item);
      const navNode = (
        <SidebarNavigationItem
          key={item.to}
          current={active}
          icon={<HkIcon name={item.icon} variant={active ? "duotone" : "linear"} size={18} />}
          render={<Link to={item.to} activeOptions={{ exact: Boolean(item.exact) }} />}
        >
          {item.label}
        </SidebarNavigationItem>
      );
      return navNode;
    });

  const sidebarToggle = useMemo(
    () => (
      <Tooltip content={collapsed ? "사이드바 펼치기 (Ctrl+B)" : "사이드바 접기 (Ctrl+B)"}>
        <Button
          variant="plain"
          size="s"
          aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
          onClick={toggleCollapsed}
        >
          <HkIcon name="sidebar" variant={collapsed ? "linear" : "duotone"} size={18} />
        </Button>
      </Tooltip>
    ),
    [collapsed, toggleCollapsed],
  );

  const chromeValue = useMemo(
    () => ({ sidebarToggle, openSearch }),
    [sidebarToggle, openSearch],
  );

  const spaceItems =
    space === "admin"
      ? ADMIN_NAV_ITEMS
      : space === "account"
        ? ACCOUNT_NAV_ITEMS
        : WORKSPACE_NAV_ITEMS;

  return (
    <div className="den-app-shell" data-den-layout={layout} data-dragging={dragging ? "" : undefined}>
      <div className="den-shell-stage">
        <aside
          className="den-rail"
          data-collapsed={collapsed ? "" : undefined}
          style={collapsed ? undefined : { width: `${sidebarWidth}px` }}
        >
          <SidebarNavigation
            label="Den 공간 탐색"
            collapsed={collapsed}
            className="den-rail-nav"
            header={
              <div className="den-rail-header">
                {space === "workspace" ? (
                  <Link to="/" className="den-brand-link" title="Den 홈">
                    <span className="den-brand-mark" aria-hidden="true">
                      <HkIcon name="layers" variant="duotone" size={16} />
                    </span>
                    {!collapsed ? <span className="den-brand-name">Den</span> : null}
                  </Link>
                ) : (
                  <Link
                    to="/"
                    className="den-space-back"
                    title="워크스페이스로 돌아가기"
                  >
                    <HkIcon name="arrow-left" size={16} />
                    {!collapsed ? (
                      <span className="den-space-title">{getSpaceTitle(space)}</span>
                    ) : null}
                  </Link>
                )}
              </div>
            }
            footer={
              <div className="den-rail-footer">
                {space === "workspace" && isAdmin ? (
                  <SidebarNavigationItem
                    icon={<HkIcon name="shield" size={18} />}
                    render={<Link to="/admin/governance" />}
                  >
                    <span className="den-nav-row-split">
                      <span>운영 · 관리</span>
                      <HkIcon name="arrow-right" size={14} className="den-nav-trailing" />
                    </span>
                  </SidebarNavigationItem>
                ) : null}

                {collapsed ? (
                  <Tooltip content={`${user.displayName} · 계정 설정`}>
                    <Button
                      variant="plain"
                      size="s"
                      popoverTarget={ME_POPOVER_ID}
                      aria-label={`${user.displayName} 계정 및 설정 메뉴`}
                      className="den-me-trigger"
                    >
                      <Avatar src={avatarSrc} name={user.displayName} size="s" color="brand" />
                    </Button>
                  </Tooltip>
                ) : (
                  <button
                    type="button"
                    popoverTarget={ME_POPOVER_ID}
                    aria-label={`${user.displayName} 계정 및 설정 메뉴`}
                    className="den-user-box"
                  >
                    <Avatar src={avatarSrc} name={user.displayName} size="s" color="brand" />
                    <span className="den-user-box-meta">
                      <span className="den-user-box-name">{user.displayName}</span>
                      <span className="den-user-box-email">{user.email}</span>
                    </span>
                    <span className="den-user-box-gear" aria-hidden="true">
                      <HkIcon name="settings" size={16} />
                    </span>
                  </button>
                )}
              </div>
            }
          >
            {space === "workspace" ? (
              <SidebarNavigationGroup>
                <SidebarNavigationItem
                  icon={<HkIcon name="search" size={18} />}
                  onClick={openSearch}
                >
                  <span className="den-nav-row-split">
                    <span>탐색</span>
                    <kbd className="den-kbd">Ctrl K</kbd>
                  </span>
                </SidebarNavigationItem>
              </SidebarNavigationGroup>
            ) : null}

            <SidebarNavigationGroup
              label={collapsed ? undefined : space === "workspace" ? "워크스페이스" : getSpaceTitle(space)}
            >
              {renderNavItems(spaceItems)}
            </SidebarNavigationGroup>
          </SidebarNavigation>

          {!collapsed ? (
            <div
              className="den-rail-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="사이드바 너비 조절"
              onPointerDown={handleResizeStart}
            />
          ) : null}
        </aside>

        <div className="den-surface-wrap">
          <main className="den-surface">
            <PageChromeProvider value={chromeValue}>{children}</PageChromeProvider>
          </main>
        </div>
      </div>

      <footer className="den-bottom-bar" aria-label="상태 및 빠른 도구">
        <div className="den-bottom-bar-left">
          <span className="den-mono">Den v0.1.0</span>
        </div>

        <div className="den-bottom-bar-right">
          <Link to="/account/developer" className="den-bottom-link">
            <HkIcon name="code" size={14} />
            <span>개발자 연동</span>
          </Link>
          <button
            type="button"
            className="den-bottom-link"
            popoverTarget={AI_POPOVER_ID}
          >
            <HkIcon name="sparkles" variant="duotone" size={14} />
            <span>AI 비서</span>
          </button>
        </div>
      </footer>

      <Popover id={ME_POPOVER_ID} label="내 계정 메뉴" material="frost" className="den-me-popover">
        <div className="den-me-menu">
          <div className="den-me-card">
            <Avatar src={avatarSrc} name={user.displayName} size="m" color="brand" />
            <div className="den-me-meta">
              <div className="den-me-name">{user.displayName}</div>
              <div className="den-me-email">{user.email}</div>
            </div>
            <Badge color={isAdmin ? "brand" : "neutral"} variant="outlined" size="xs">
              {getRoleLabel(user.role)}
            </Badge>
          </div>

          <Divider decorative />

          <div className="den-me-links">
            {ACCOUNT_NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="den-me-item"
                onClick={() => closePopover(ME_POPOVER_ID)}
              >
                <HkIcon name={item.icon} size={16} />
                <span>{item.label}</span>
              </Link>
            ))}
            {isAdmin ? (
              <Link
                to="/admin/governance"
                className="den-me-item"
                onClick={() => closePopover(ME_POPOVER_ID)}
              >
                <HkIcon name="shield" size={16} />
                <span>운영 · 관리</span>
              </Link>
            ) : null}
          </div>

          <Divider decorative />

          <button
            type="button"
            className="den-me-item den-me-item-danger"
            onClick={() => void handleLogout()}
          >
            <HkIcon name="lock" size={16} />
            <span>로그아웃</span>
          </button>
        </div>
      </Popover>

      <Popover
        id={AI_POPOVER_ID}
        label="AI 비서 안내"
        material="frost"
        className="den-ai-popover"
      >
        <div className="den-stack-xs" style={{ maxWidth: "280px" }}>
          <div className="den-row">
            <HkIcon name="sparkles" variant="duotone" size={18} />
            <strong>개인 AI 비서 (Phase 2 예정)</strong>
          </div>
          <p className="den-muted" style={{ margin: 0 }}>
            레이어 1 지식과 장착 스킬을 직접 호출하는 1:1 채팅 UI가 Phase 2(v0.2)에서 이 자리에
            연결됩니다.
          </p>
        </div>
      </Popover>

      <PhoneBar
        pathname={pathname}
        user={user}
        onOpenSearch={openSearch}
        onLogout={handleLogout}
      />

      <CommandSearchModal
        open={searchOpen}
        isAdmin={isAdmin}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  );
}
