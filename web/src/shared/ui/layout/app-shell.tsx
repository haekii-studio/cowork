import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { Icon } from "@/shared/ui/icon";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { UserView } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { useResizablePaneWidth } from "@/shared/lib/use-resizable-pane-width";
import { BrandMark } from "@/shared/ui/brand-mark";
import { CommandSearchModal } from "./command-search-modal";
import {
  ACCOUNT_NAV_ITEMS,
  ADMIN_NAV_GROUPS,
  WORKSPACE_NAV_ITEMS,
  getSpaceTitle,
  isNavItemActive,
  spaceOf,
  type NavItem,
} from "./nav";
import { PageChromeProvider } from "./page-chrome";
import { PhoneBar } from "./phone-bar";
import { SplitResizer } from "./split-resizer";

interface AppShellProps {
  user: UserView;
  children: ReactNode;
}

const SIDEBAR_WIDTH_KEY = "den:shell:sidebar-width";
const SIDEBAR_COLLAPSED_KEY = "den:shell:sidebar-collapsed";
const FAV_APPS_EXPANDED_KEY = "coop:shell:fav-apps-expanded";
const DEFAULT_SIDEBAR_WIDTH = 248;
const MIN_SIDEBAR_WIDTH = 212;
const MAX_SIDEBAR_WIDTH = 340;
const ME_POPOVER_ID = "den-me-popover";

function readSidebarCollapsed(): boolean {
  return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
}

function readFavAppsExpanded(): boolean {
  return localStorage.getItem(FAV_APPS_EXPANDED_KEY) !== "0";
}

function closePopover(id: string): void {
  const el = document.getElementById(id) as (HTMLElement & { hidePopover?: () => void }) | null;
  el?.hidePopover?.();
}

export function AppShell({ user, children }: AppShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { layout, avatarStyle } = useDenTheme();
  const branding = useWorkspaceBranding();

  const [collapsed, setCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [favAppsExpanded, setFavAppsExpanded] = useState<boolean>(readFavAppsExpanded);
  const {
    width: sidebarWidth,
    dragging,
    handleResizeStart,
    handleReset: handleSidebarReset,
    handleKeyDown: handleSidebarKeyDown,
  } = useResizablePaneWidth({
    storageKey: SIDEBAR_WIDTH_KEY,
    defaultWidth: DEFAULT_SIDEBAR_WIDTH,
    minWidth: MIN_SIDEBAR_WIDTH,
    maxWidth: MAX_SIDEBAR_WIDTH,
    disabled: collapsed,
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [meOpen, setMeOpen] = useState(false);
  const mobileSheetRef = useRef<HTMLDialogElement>(null);

  const isAdmin = isAdminRole(user.role);

  const activeExploreAppSlug = useMemo(() => {
    if (pathname !== "/explore") return null;
    const params = new URLSearchParams(searchStr);
    return params.get("app");
  }, [pathname, searchStr]);

  const favoriteAppsQuery = useQuery({
    queryKey: denQueryKeys.appFavorites,
    queryFn: () => denApi.apps.listFavorites(),
    staleTime: 30_000,
  });

  const adminNavAppsQuery = useQuery({
    queryKey: denQueryKeys.adminNavApps,
    queryFn: () => denApi.apps.listAdminNav(),
    enabled: isAdmin,
    staleTime: 30_000,
  });

  const notifSummaryQuery = useQuery({
    queryKey: denQueryKeys.notifications(false),
    queryFn: () => denApi.notifications.list({ limit: 20 }),
    staleTime: 20_000,
  });

  const favoriteApps = favoriteAppsQuery.data ?? [];
  const adminNavApps = adminNavAppsQuery.data ?? [];
  const unreadNotificationCount = notifSummaryQuery.data?.unreadCount ?? 0;

  useEffect(() => {
    const el = document.getElementById(ME_POPOVER_ID);
    if (!el) return;
    const onToggle = (ev: Event) => {
      const toggleEv = ev as ToggleEvent;
      setMeOpen(toggleEv.newState === "open");
    };
    el.addEventListener("toggle", onToggle);
    return () => el.removeEventListener("toggle", onToggle);
  }, []);

  const space = spaceOf(pathname);
  const avatarSrc = useMemo(
    () => avatarPresetDataUri({ style: avatarStyle, seed: user.id }),
    [avatarStyle, user.id],
  );

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      return next;
    });
  }, []);

  const toggleFavAppsExpanded = useCallback(() => {
    setFavAppsExpanded((prev) => {
      const next = !prev;
      localStorage.setItem(FAV_APPS_EXPANDED_KEY, next ? "1" : "0");
      return next;
    });
  }, []);

  const openSearch = useCallback(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
      void navigate({ to: "/search" });
      return;
    }
    setSearchOpen(true);
  }, [navigate]);

  const openMobileMenu = useCallback(() => {
    mobileSheetRef.current?.showModal();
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
      return (
        <SidebarNavigationItem
          key={item.to}
          current={active}
          icon={<Icon name={item.icon} variant={active ? "duotone" : "linear"} size={18} />}
          render={<Link to={item.to} activeOptions={{ exact: Boolean(item.exact) }} />}
        >
          {item.label}
        </SidebarNavigationItem>
      );
    });

  const renderWorkspaceNav = () =>
    WORKSPACE_NAV_ITEMS.map((item) => {
      if (item.to === "/explore") {
        const active = pathname === "/explore" && !activeExploreAppSlug;
        const hasFavorites = favoriteApps.length > 0;
        return (
          <div key={item.to} className="coop-nav-apps-group">
            <div className="coop-nav-apps-head">
              <SidebarNavigationItem
                current={active}
                icon={
                  <Icon
                    name={item.icon}
                    variant={pathname === "/explore" ? "duotone" : "linear"}
                    size={18}
                  />
                }
                render={<Link to="/explore" />}
              >
                {item.label}
              </SidebarNavigationItem>
              {!collapsed && hasFavorites ? (
                <button
                  type="button"
                  className="coop-nav-apps-toggle"
                  aria-expanded={favAppsExpanded}
                  aria-label={favAppsExpanded ? "즐겨찾기 앱 접기" : "즐겨찾기 앱 펼치기"}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFavAppsExpanded();
                  }}
                >
                  <Icon
                    name={favAppsExpanded ? "chevron-down" : "chevron-right"}
                    size={13}
                  />
                </button>
              ) : null}
            </div>

            {!collapsed && hasFavorites && favAppsExpanded ? (
              <div className="coop-nav-fav-tree" role="group" aria-label="즐겨찾기 앱">
                {favoriteApps.map((fav) => {
                  const favActive = pathname === "/explore" && activeExploreAppSlug === fav.slug;
                  return (
                    <Link
                      key={fav.slug}
                      to="/explore"
                      search={{ app: fav.slug }}
                      className="coop-nav-fav-item"
                      aria-current={favActive ? "page" : undefined}
                      title={fav.title}
                    >
                      <span className="coop-nav-fav-icon" aria-hidden="true">
                        {fav.iconUrl ? (
                          <img src={fav.iconUrl} alt="" />
                        ) : (
                          <Icon
                            name="grid"
                            variant={favActive ? "duotone" : "linear"}
                            size={12}
                          />
                        )}
                      </span>
                      <span className="coop-nav-fav-label">{fav.title}</span>
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      }

      if (item.to === "/notifications") {
        const active = pathname === "/notifications";
        return (
          <SidebarNavigationItem
            key={item.to}
            current={active}
            icon={
              <Icon
                name="bell"
                variant={active || unreadNotificationCount > 0 ? "duotone" : "linear"}
                size={18}
              />
            }
            end={
              !collapsed && unreadNotificationCount > 0 ? (
                <Badge color="brand" variant="filled" size="xs">
                  {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                </Badge>
              ) : undefined
            }
            render={<Link to="/notifications" />}
          >
            {item.label}
          </SidebarNavigationItem>
        );
      }

      const active = isNavItemActive(pathname, item);
      return (
        <SidebarNavigationItem
          key={item.to}
          current={active}
          icon={<Icon name={item.icon} variant={active ? "duotone" : "linear"} size={18} />}
          render={<Link to={item.to} activeOptions={{ exact: Boolean(item.exact) }} />}
        >
          {item.label}
        </SidebarNavigationItem>
      );
    });

  const sidebarToggle = useMemo(
    () => (
      <Tooltip content={collapsed ? "사이드바 펼치기 (Ctrl+B)" : "사이드바 접기 (Ctrl+B)"}>
        <Button
          variant="plain"
          size="s"
          className="den-header-icon-btn"
          aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
          onClick={toggleCollapsed}
        >
          <Icon name="sidebar" variant={collapsed ? "linear" : "duotone"} size={18} />
        </Button>
      </Tooltip>
    ),
    [collapsed, toggleCollapsed],
  );

  const chromeValue = useMemo(
    () => ({
      sidebarToggle,
      openSearch,
      openMobileMenu,
      unreadNotificationCount,
    }),
    [sidebarToggle, openSearch, openMobileMenu, unreadNotificationCount],
  );

  return (
    <div className="den-app-shell" data-den-layout={layout} data-dragging={dragging ? "" : undefined}>
      <a href="#den-main-content" className="den-skip-link">
        본문으로 건너뛰기
      </a>
      <div className="den-shell-stage">
        <aside
          className="den-rail"
          data-collapsed={collapsed ? "" : undefined}
          style={collapsed ? undefined : { width: `${sidebarWidth}px` }}
        >
          <SidebarNavigation
            label={`${branding.name} 공간 탐색`}
            collapsed={collapsed}
            className="den-rail-nav"
            header={
              <div className="den-rail-header">
                {space === "workspace" ? (
                  <Link to="/messages" className="den-brand-link" title={`${branding.name} 메시지`}>
                    <BrandMark branding={branding} size="s" />
                    {!collapsed ? <span className="den-brand-name">{branding.name}</span> : null}
                  </Link>
                ) : (
                  <Link
                    to="/messages"
                    className="den-space-back"
                    title="워크스페이스로 돌아가기"
                  >
                    <Icon name="arrow-left" size={16} />
                    {!collapsed ? (
                      <span className="den-space-title">워크스페이스로</span>
                    ) : null}
                  </Link>
                )}
              </div>
            }
            footer={
              <div className="den-rail-footer">
                {space === "workspace" ? (
                  <div className="den-rail-utility">
                    {isAdmin ? (
                      <SidebarNavigationItem
                        icon={<Icon name="settings" size={18} />}
                        render={<Link to="/admin/bots" />}
                      >
                        관리자 설정
                      </SidebarNavigationItem>
                    ) : null}
                    <SidebarNavigationItem
                      icon={<Icon name="code" size={18} />}
                      render={<Link to="/account/developer" />}
                    >
                      개발자 연동
                    </SidebarNavigationItem>
                    <SidebarNavigationItem
                      icon={<Icon name="search" size={18} />}
                      end={!collapsed ? <kbd className="den-kbd">Ctrl K</kbd> : undefined}
                      onClick={openSearch}
                    >
                      빠른 검색
                    </SidebarNavigationItem>
                  </div>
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
                      <Avatar
                        src={avatarSrc}
                        name={user.displayName}
                        size="m"
                        shape="rounded"
                        color="brand"
                      />
                    </Button>
                  </Tooltip>
                ) : (
                  <button
                    type="button"
                    popoverTarget={ME_POPOVER_ID}
                    aria-label={`${user.displayName} 계정 및 설정 메뉴`}
                    aria-expanded={meOpen}
                    data-open={meOpen ? "" : undefined}
                    className="den-user-box"
                  >
                    <Avatar
                      src={avatarSrc}
                      name={user.displayName}
                      size="m"
                      shape="rounded"
                      color="brand"
                    />
                    <span className="den-user-box-meta">
                      <span className="den-user-box-name">{user.displayName}</span>
                      <span className="den-user-box-email">{user.email}</span>
                    </span>
                    <span className="den-user-box-more" aria-hidden="true">
                      <Icon name="menu-dots-vertical" size={16} />
                    </span>
                  </button>
                )}
              </div>
            }
          >
            {space === "admin" ? (
              <>
                {ADMIN_NAV_GROUPS.map((group) => (
                  <SidebarNavigationGroup
                    key={group.label}
                    label={collapsed ? undefined : group.label}
                  >
                    {renderNavItems(group.items)}
                  </SidebarNavigationGroup>
                ))}
                {adminNavApps.length > 0 ? (
                  <SidebarNavigationGroup label={collapsed ? undefined : "설치된 앱 관리"}>
                    {adminNavApps.map((app) => {
                      const targetPath = `/admin/apps/${app.slug}`;
                      const active = pathname === targetPath || pathname.startsWith(`${targetPath}/`);
                      return (
                        <SidebarNavigationItem
                          key={app.slug}
                          current={active}
                          icon={
                            <Icon
                              name="grid"
                              variant={active ? "duotone" : "linear"}
                              size={18}
                            />
                          }
                          render={<Link to="/admin/apps/$slug" params={{ slug: app.slug }} />}
                        >
                          {app.title}
                        </SidebarNavigationItem>
                      );
                    })}
                  </SidebarNavigationGroup>
                ) : null}
              </>
            ) : space === "account" ? (
              <SidebarNavigationGroup label={collapsed ? undefined : getSpaceTitle(space)}>
                {renderNavItems(ACCOUNT_NAV_ITEMS)}
              </SidebarNavigationGroup>
            ) : (
              <SidebarNavigationGroup>{renderWorkspaceNav()}</SidebarNavigationGroup>
            )}
          </SidebarNavigation>
        </aside>

        {!collapsed ? (
          <SplitResizer
            label="사이드바 너비 조절"
            active={dragging}
            edge="between"
            valueNow={sidebarWidth}
            valueMin={MIN_SIDEBAR_WIDTH}
            valueMax={MAX_SIDEBAR_WIDTH}
            onResizeStart={handleResizeStart}
            onReset={handleSidebarReset}
            onKeyDown={handleSidebarKeyDown}
          />
        ) : null}

        <div className="den-surface-wrap">
          <main id="den-main-content" tabIndex={-1} className="den-surface">
            <PageChromeProvider value={chromeValue}>
              <div className="den-route-content" data-hkui-transition-content="">
                {children}
              </div>
            </PageChromeProvider>
          </main>
        </div>
      </div>

      <Popover
        id={ME_POPOVER_ID}
        label="내 계정 메뉴"
        placement="end"
        material="frost"
        className="den-me-popover"
      >
        <div className="den-me-menu">
          <div className="den-me-card">
            <Avatar
              src={avatarSrc}
              name={user.displayName}
              size="m"
              shape="rounded"
              color="brand"
            />
            <div className="den-me-meta">
              <div className="den-me-name">{user.displayName}</div>
              <div className="den-me-email">{user.email}</div>
            </div>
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
                <Icon name={item.icon} size={16} />
                <span>{item.label}</span>
              </Link>
            ))}
            {isAdmin ? (
              <Link
                to="/admin/git"
                className="den-me-item"
                onClick={() => closePopover(ME_POPOVER_ID)}
              >
                <Icon name="shield" size={16} />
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
            <Icon name="logout" size={16} />
            <span>로그아웃</span>
          </button>
        </div>
      </Popover>

      <PhoneBar
        pathname={pathname}
        user={user}
        floating={
          pathname !== "/search" &&
          !(pathname.startsWith("/messages/") && pathname.length > "/messages/".length)
        }
        sheetRef={mobileSheetRef}
        adminNavApps={adminNavApps}
        unreadNotificationCount={unreadNotificationCount}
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
