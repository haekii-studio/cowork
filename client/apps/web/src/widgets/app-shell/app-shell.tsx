import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { registerGlobalMutationErrorHandler } from "@/shared/api/query-client";
import { clearActiveHostCredential } from "@/features/hosts";
import { MessagingRealtimeProvider, NewRoomDialog } from "@/features/messaging";
import { unsubscribeCurrentBrowserPushOnLogout } from "@/features/notifications";
import { PwaContextBanner } from "@/features/pwa";
import {
  getPendingUpdateSummary,
  useDesktopUpdaterState,
} from "@/features/updater";
import { InboxPanel } from "@/features/workspace/inbox-panel";
import { PRESENCE_META, useMyPresence } from "@/features/workspace/presence-adapter";
import { UserDock } from "@/features/workspace/user-dock";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { ChatRoomKind, ChatRoomType, UserView } from "@/shared/api/types";
import { getHostStorageItem, setHostStorageItem } from "@/shared/lib/host-storage";
import { canViewBuilderSources, getRoleLabel, hasPermission, isAdminRole } from "@/shared/lib/permissions";
import { useIsWideDesktop } from "@/shared/lib/use-is-wide-desktop";
import { setUnreadTitleCount, syncAppBadge } from "@/shared/platform/notification-adapter";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";
import { CommandSearchModal } from "@/shared/ui/layout/command-search-modal";
import { spaceOf } from "@/shared/ui/layout/nav";
import { PageChromeProvider } from "@/shared/ui/layout/page-chrome";
import { useResizablePanel, WorkspacePanelResizer } from "@/shared/ui/layout/panel-resizer";
import { PhoneBar } from "@/shared/ui/layout/phone-bar";
import { SettingsShell } from "@/shared/ui/layout/settings-shell";
import {
  WorkspaceShellProvider,
  type NewRoomInitialMode,
  type RoomSettingsRequest,
  type WorkspaceTopbarMeta,
} from "@/shared/ui/layout/workspace-shell-context";
import { BuilderSidebar } from "./builder-sidebar";
import { NotificationRuntimeSync } from "./notification-runtime-sync";
import { UnifiedTopBar } from "./unified-top-bar";
import { WorkspaceSidebar } from "./workspace-sidebar";

const SIDEBAR_STORAGE_KEY = "fellow:ws:sidebar-width";
const LEGACY_SIDEBAR_STORAGE_KEYS = ["cowork:ws:sidebar-width", "coop:ws:sidebar-width"] as const;
const SIDEBAR_OPEN_KEY = "fellow:ws:sidebar-open";
const SIDEBAR_DEFAULT_WIDTH = 268;
const SIDEBAR_MIN_WIDTH = 216;
const SIDEBAR_MAX_WIDTH = 400;

function getSidebarMaxWidth(): number {
  return typeof window !== "undefined"
    ? Math.floor(window.innerWidth * 0.42)
    : SIDEBAR_MAX_WIDTH;
}

interface AppShellProps {
  user: UserView;
  children: ReactNode;
}

export function AppShell({ user, children }: AppShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const myPresence = useMyPresence();
  const isWideDesktop = useIsWideDesktop();
  const updaterSnapshot = useDesktopUpdaterState();
  const pendingUpdates = getPendingUpdateSummary(updaterSnapshot);

  const [sidebarOpen, setSidebarOpen] = useState(
    () => getHostStorageItem(SIDEBAR_OPEN_KEY) !== "0",
  );
  const [topbarMeta, setTopbarMeta] = useState<WorkspaceTopbarMeta | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [newRoomState, setNewRoomState] = useState<{
    open: boolean;
    mode: NewRoomInitialMode;
  }>({ open: false, mode: "dm" });
  const [roomSettingsRequest, setRoomSettingsRequest] =
    useState<RoomSettingsRequest | null>(null);
  const [asideResizing, setAsideResizing] = useState(false);
  const settingsNonceRef = useRef(0);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => {
      const next = !prev;
      setHostStorageItem(SIDEBAR_OPEN_KEY, next ? "1" : "0");
      return next;
    });
  }, []);

  const {
    setPanelNode: setSidebarNode,
    width: sidebarWidth,
    isResizing: isSidebarResizing,
    resizerProps: sidebarResizerProps,
  } = useResizablePanel({
    storageKey: SIDEBAR_STORAGE_KEY,
    legacyStorageKeys: LEGACY_SIDEBAR_STORAGE_KEYS,
    defaultWidth: SIDEBAR_DEFAULT_WIDTH,
    minWidth: SIDEBAR_MIN_WIDTH,
    maxWidth: SIDEBAR_MAX_WIDTH,
    edge: "end",
    getMaxWidth: getSidebarMaxWidth,
    onCollapse: toggleSidebar,
  });

  const isAdmin = isAdminRole(user.role);
  const space = spaceOf(pathname);
  const isBuilderRoute = pathname === "/builder" || pathname.startsWith("/builder/");
  const userRoleLabel = user.roles?.[0]?.name ?? getRoleLabel(user.role);
  const presenceMeta = PRESENCE_META[myPresence.status];
  const presenceLabel = myPresence.message.trim() || presenceMeta.label;

  const activeAppSlug = useMemo(() => {
    if (!pathname.startsWith("/apps/")) return null;
    const slug = pathname.slice("/apps/".length).split(/[/?#]/)[0];
    return slug || null;
  }, [pathname]);

  const isViewingExternalApp = Boolean(activeAppSlug);

  const appsQuery = useQuery({
    queryKey: fellowQueryKeys.apps,
    queryFn: () => fellowApi.apps.list(),
    staleTime: 30_000,
    enabled: space === "workspace",
  });

  const roomsQuery = useQuery({
    queryKey: fellowQueryKeys.messagingRooms,
    queryFn: () => fellowApi.messaging.listRooms(),
    staleTime: 10_000,
  });

  const directoryQuery = useQuery({
    queryKey: fellowQueryKeys.messagingDirectory,
    queryFn: () => fellowApi.messaging.directory(),
    staleTime: 30_000,
    enabled: space === "workspace" && newRoomState.open,
  });

  const notifSummaryQuery = useQuery({
    queryKey: fellowQueryKeys.notifications(false, 20),
    queryFn: () => fellowApi.notifications.list({ limit: 20 }),
    staleTime: 20_000,
  });

  const apps = appsQuery.data ?? [];
  const rooms = roomsQuery.data ?? [];
  const unreadNotificationCount = notifSummaryQuery.data?.unreadCount ?? 0;

  const openSearch = useCallback(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
      void navigate({ to: "/search" });
      return;
    }
    setSearchOpen(true);
  }, [navigate]);

  const openNewRoom = useCallback((mode: NewRoomInitialMode = "dm") => {
    setNewRoomState({ open: true, mode });
  }, []);

  const toggleInbox = useCallback(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
      void navigate({ to: "/inbox" });
      return;
    }
    setInboxOpen((prev) => !prev);
  }, [navigate]);

  const requestRoomSettings = useCallback(
    (roomId: string) => {
      settingsNonceRef.current += 1;
      setRoomSettingsRequest({ roomId, nonce: settingsNonceRef.current });
      if (pathname !== `/messages/${roomId}`) {
        void navigate({ to: "/messages/$roomId", params: { roomId } });
      }
    },
    [navigate, pathname],
  );

  const clearRoomSettingsRequest = useCallback(() => {
    setRoomSettingsRequest(null);
  }, []);

  useEffect(() => {
    registerGlobalMutationErrorHandler((error) => {
      const description =
        error instanceof ProblemDetailsError
          ? error.message
          : error instanceof Error
            ? error.message
            : "잠시 후 다시 시도해 주세요.";
      toast.show({
        title: "요청 처리에 실패했습니다",
        description,
        color: "danger",
      });
    });
    return () => registerGlobalMutationErrorHandler(null);
  }, [toast]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (
        space !== "workspace" ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.key !== "[" ||
        searchOpen ||
        newRoomState.open
      ) {
        return;
      }
      if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
        return;
      }
      if (typeof document !== "undefined" && document.querySelector("dialog[open]")) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.closest("[contenteditable='true'], [role='textbox']"))
      ) {
        return;
      }
      e.preventDefault();
      toggleSidebar();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [space, searchOpen, newRoomState.open, toggleSidebar]);

  const handleLogout = useCallback(async () => {
    await unsubscribeCurrentBrowserPushOnLogout();
    try {
      await fellowApi.auth.logout();
    } catch {
      // 서버가 오프라인이거나 토큰이 만료된 경우에도 로컬 세션 정리는 계속 진행합니다.
    }
    syncAppBadge(0);
    setUnreadTitleCount(0);
    if (isDesktopRuntime()) {
      await clearActiveHostCredential();
      queryClient.clear();
    } else {
      queryClient.removeQueries({ queryKey: fellowQueryKeys.me });
    }
    toast.show({ title: "로그아웃했어요.", color: "neutral" });
    await navigate({ to: "/login" });
  }, [navigate, queryClient, toast]);

  const createRoomMutation = useMutation({
    mutationFn: (payload: {
      kind: ChatRoomKind;
      roomType?: ChatRoomType;
      targetUserId?: string;
      targetBotId?: string;
      name?: string;
      description?: string;
      memberUserIds?: string[];
      memberBotIds?: string[];
    }) => fellowApi.messaging.createOrOpenRoom(payload),
    onSuccess: async (detail) => {
      await queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
      setNewRoomState((prev) => ({ ...prev, open: false }));
      await navigate({ to: "/messages/$roomId", params: { roomId: detail.id } });
    },
    onError: (err) => {
      toast.show({
        title: "대화를 시작하지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const sidebarToggle = useMemo(
    () => (
      <Tooltip content="빠른 검색 (Ctrl+K)">
        <Button
          variant="plain"
          size="s"
          className="fellow-header-icon-btn"
          aria-label="빠른 검색"
          onClick={openSearch}
        >
          <Icon name="search" size={17} />
        </Button>
      </Tooltip>
    ),
    [openSearch],
  );

  const chromeValue = useMemo(
    () => ({
      sidebarToggle,
      openSearch,
      openMobileMenu: () => {
        void navigate({ to: "/account" });
      },
      unreadNotificationCount,
    }),
    [sidebarToggle, openSearch, navigate, unreadNotificationCount],
  );

  const shellCtxValue = useMemo(
    () => ({
      sidebarOpen,
      toggleSidebar,
      topbarMeta,
      setTopbarMeta,
      inboxOpen,
      setInboxOpen,
      toggleInbox,
      openNewRoom,
      requestRoomSettings,
      roomSettingsRequest,
      clearRoomSettingsRequest,
      openSearch,
      setPanelResizing: setAsideResizing,
    }),
    [
      sidebarOpen,
      toggleSidebar,
      topbarMeta,
      inboxOpen,
      toggleInbox,
      openNewRoom,
      requestRoomSettings,
      roomSettingsRequest,
      clearRoomSettingsRequest,
      openSearch,
    ],
  );

  if (space === "admin" || space === "account") {
    return (
      <MessagingRealtimeProvider>
        <NotificationRuntimeSync
          user={user}
          rooms={rooms}
          unreadNotificationCount={unreadNotificationCount}
          activeRoomId={null}
        />
        <PageChromeProvider value={chromeValue}>
          <SettingsShell
            branding={branding}
            space={space}
            pathname={pathname}
            searchStr={searchStr}
          >
            {children}
          </SettingsShell>
          <CommandSearchModal
            open={searchOpen}
            isAdmin={isAdmin}
            onClose={() => setSearchOpen(false)}
          />
        </PageChromeProvider>
      </MessagingRealtimeProvider>
    );
  }

  const showPhoneBar =
    !isViewingExternalApp &&
    pathname !== "/search" &&
    !(pathname.startsWith("/messages/") && pathname.length > "/messages/".length);

  return (
    <MessagingRealtimeProvider>
      <NotificationRuntimeSync
        user={user}
        rooms={rooms}
        unreadNotificationCount={unreadNotificationCount}
        activeRoomId={topbarMeta?.activeRoomId ?? null}
      />
      <WorkspaceShellProvider value={shellCtxValue}>
      <PageChromeProvider value={chromeValue}>
        <div
          className="fellow-ws-shell"
          data-sidebar-open={sidebarOpen ? "true" : "false"}
          data-dragging={isSidebarResizing || asideResizing ? "" : undefined}
        >
          <a href="#fellow-main-content" className="fellow-skip-link">
            본문으로 건너뛰기
          </a>

          <UnifiedTopBar
            branding={branding}
            pathname={pathname}
            apps={apps}
            activeAppSlug={activeAppSlug}
            sidebarOpen={sidebarOpen}
            sidebarWidth={sidebarWidth}
            inboxOpen={inboxOpen}
            isAdmin={isAdmin}
            topbarMeta={topbarMeta}
            onToggleSidebar={toggleSidebar}
            onOpenSearch={openSearch}
            onToggleInbox={toggleInbox}
            onLogout={handleLogout}
          />

          <div className="fellow-ws-stage">
            {sidebarOpen ? (
              <aside
                ref={setSidebarNode}
                className="fellow-ws-left-cluster"
                aria-label="워크스페이스 내비게이션"
                style={
                  { "--fellow-ws-sidebar-width": `${sidebarWidth}px` } as CSSProperties
                }
              >
                {isBuilderRoute ? (
                  <BuilderSidebar
                    pathname={pathname}
                    searchStr={searchStr}
                    canViewSources={canViewBuilderSources(user)}
                  />
                ) : (
                  <WorkspaceSidebar
                    pathname={pathname}
                    apps={apps}
                    activeAppSlug={activeAppSlug}
                    activeRoomId={topbarMeta?.activeRoomId ?? null}
                    rooms={rooms}
                    canManagePlugins={hasPermission(user, "apps.approve")}
                    onOpenNewRoom={openNewRoom}
                    onOpenRoomSettings={requestRoomSettings}
                  />
                )}
                <PwaContextBanner variant="sidebar" />
                <UserDock
                  user={user}
                  unreadCount={unreadNotificationCount}
                  inboxOpen={inboxOpen}
                  onToggleInbox={toggleInbox}
                  onLogout={handleLogout}
                />
                <WorkspacePanelResizer
                  {...sidebarResizerProps}
                  label="사이드바 너비 조절"
                  collapseShortcut="["
                />
              </aside>
            ) : null}

            <div className="fellow-ws-body">
              <main
                id="fellow-main-content"
                tabIndex={-1}
                className="fellow-ws-main"
                data-hkui-transition-content=""
              >
                {children}
              </main>

              {inboxOpen ? (
                <InboxPanel
                  mode="panel"
                  overlay={!isWideDesktop}
                  onClose={() => setInboxOpen(false)}
                />
              ) : null}
            </div>
          </div>

          <PhoneBar
            pathname={pathname}
            floating={showPhoneBar}
            unreadNotificationCount={unreadNotificationCount}
            brandingName={branding.name}
            userId={user.id}
            userDisplayName={user.displayName}
            userRoleLabel={userRoleLabel}
            userAvatarMember={user.avatarMember}
            userAvatarStyle={user.avatarStyle}
            userAvatarBgColor={user.avatarBgColor}
            userAvatarUrl={user.avatarUrl}
            userAvatarDominantColor={user.avatarDominantColor}
            presenceLabel={presenceLabel}
            presenceColor={presenceMeta.color}
            isAdmin={isAdmin}
            pendingUpdatesCount={pendingUpdates.total}
            onOpenSearch={openSearch}
            onLogout={handleLogout}
          />

          <CommandSearchModal
            open={searchOpen}
            isAdmin={isAdmin}
            onClose={() => setSearchOpen(false)}
          />

          <NewRoomDialog
            open={newRoomState.open}
            initialMode={newRoomState.mode}
            currentUserId={user.id}
            users={directoryQuery.data?.users ?? []}
            bots={directoryQuery.data?.bots ?? []}
            busy={createRoomMutation.isPending}
            onClose={() => setNewRoomState((prev) => ({ ...prev, open: false }))}
            onCreate={(payload) => createRoomMutation.mutate(payload)}
          />
        </div>
      </PageChromeProvider>
    </WorkspaceShellProvider>
    </MessagingRealtimeProvider>
  );
}
