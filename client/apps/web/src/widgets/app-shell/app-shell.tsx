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
import { NewRoomDialog } from "@/features/messaging";
import {
  getPendingUpdateSummary,
  useDesktopUpdaterState,
} from "@/features/updater";
import { InboxPanel } from "@/features/workspace/inbox-panel";
import { PRESENCE_META, useMyPresence } from "@/features/workspace/presence-adapter";
import { UserDock } from "@/features/workspace/user-dock";
import { WorkspaceAppRail } from "@/features/workspace/workspace-app-rail";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { ChatRoomKind, ChatRoomType, UserView } from "@/shared/api/types";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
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
} from "@/shared/ui/layout/workspace-shell-context";
import { WorkspaceSidebar } from "./workspace-sidebar";

const SIDEBAR_STORAGE_KEY = "cowork:ws:sidebar-width";
const LEGACY_SIDEBAR_STORAGE_KEY = "coop:ws:sidebar-width";
const SIDEBAR_DEFAULT_WIDTH = 268;
const SIDEBAR_MIN_WIDTH = 216;
const SIDEBAR_MAX_WIDTH = 400;
const APP_RAIL_WIDTH = 56;

function getSidebarMaxWidth(): number {
  return typeof window !== "undefined"
    ? Math.floor(window.innerWidth * 0.42) - APP_RAIL_WIDTH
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
  const updaterSnapshot = useDesktopUpdaterState();
  const pendingUpdates = getPendingUpdateSummary(updaterSnapshot);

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

  const {
    setPanelNode: setSidebarNode,
    width: sidebarWidth,
    isResizing: isSidebarResizing,
    resizerProps: sidebarResizerProps,
  } = useResizablePanel({
    storageKey: SIDEBAR_STORAGE_KEY,
    legacyStorageKey: LEGACY_SIDEBAR_STORAGE_KEY,
    defaultWidth: SIDEBAR_DEFAULT_WIDTH,
    minWidth: SIDEBAR_MIN_WIDTH,
    maxWidth: SIDEBAR_MAX_WIDTH,
    edge: "end",
    getMaxWidth: getSidebarMaxWidth,
  });

  const isAdmin = isAdminRole(user.role);
  const space = spaceOf(pathname);
  const userRoleLabel = user.roles?.[0]?.name ?? getRoleLabel(user.role);
  const presenceMeta = PRESENCE_META[myPresence.status];
  const presenceLabel = myPresence.message.trim() || presenceMeta.label;

  const activeAppSlug = useMemo(() => {
    if (!pathname.startsWith("/apps/")) return null;
    const slug = pathname.slice("/apps/".length).split(/[/?#]/)[0];
    return slug || null;
  }, [pathname]);

  const isFullbleedExternalApp = Boolean(activeAppSlug);
  const isExploreActive = pathname === "/explore";
  const isExploreAppOpen = useMemo(() => {
    if (!isExploreActive) return false;
    const params = new URLSearchParams(searchStr);
    return Boolean(params.get("app")?.trim());
  }, [isExploreActive, searchStr]);
  // /explore와 /apps/$slug 모두 데스크톱 워크스페이스 사이드바(채팅방/DM 목록)를 숨기고 56px 단독 레일만 표시합니다.
  const hideWorkspaceSidebar = isFullbleedExternalApp || isExploreActive;
  const isViewingExternalApp = isFullbleedExternalApp || isExploreAppOpen;

  const appsQuery = useQuery({
    queryKey: coworkQueryKeys.apps,
    queryFn: () => coworkApi.apps.list(),
    staleTime: 30_000,
    enabled: space === "workspace",
  });

  const roomsQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRooms,
    queryFn: () => coworkApi.messaging.listRooms(),
    staleTime: 10_000,
    enabled: space === "workspace",
  });

  const directoryQuery = useQuery({
    queryKey: coworkQueryKeys.messagingDirectory,
    queryFn: () => coworkApi.messaging.directory(),
    staleTime: 30_000,
    enabled: space === "workspace" && newRoomState.open,
  });

  const notifSummaryQuery = useQuery({
    queryKey: coworkQueryKeys.notifications(false, 20),
    queryFn: () => coworkApi.notifications.list({ limit: 20 }),
    staleTime: 20_000,
    enabled: space === "workspace",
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
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await coworkApi.auth.logout();
    } catch {
      // 서버가 오프라인이거나 토큰이 만료된 경우에도 로컬 세션 정리는 계속 진행합니다.
    }
    if (isDesktopRuntime()) {
      await clearActiveHostCredential();
      queryClient.clear();
    } else {
      queryClient.removeQueries({ queryKey: coworkQueryKeys.me });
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
    }) => coworkApi.messaging.createOrOpenRoom(payload),
    onSuccess: async (detail) => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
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
          className="cowork-header-icon-btn"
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
    );
  }

  const showPhoneBar =
    !isViewingExternalApp &&
    pathname !== "/search" &&
    !(pathname.startsWith("/messages/") && pathname.length > "/messages/".length);

  return (
    <WorkspaceShellProvider value={shellCtxValue}>
      <PageChromeProvider value={chromeValue}>
        <div
          className="cowork-ws-shell"
          data-dragging={isSidebarResizing || asideResizing ? "" : undefined}
        >
          <a href="#cowork-main-content" className="cowork-skip-link">
            본문으로 건너뛰기
          </a>

          {hideWorkspaceSidebar ? (
            <aside className="cowork-ws-app-rail-solo" aria-label="연결 제품 전환 및 내 계정">
              <div className="flex flex-col items-center gap-2">
                <WorkspaceAppRail
                  branding={branding}
                  apps={apps}
                  activeAppSlug={activeAppSlug}
                  isExploreActive={isExploreActive}
                  className="flex flex-col items-center gap-2"
                />
              </div>
              <UserDock
                user={user}
                unreadCount={unreadNotificationCount}
                inboxOpen={inboxOpen}
                compact
                onToggleInbox={toggleInbox}
                onLogout={handleLogout}
              />
            </aside>
          ) : (
            <aside
              ref={setSidebarNode}
              className="cowork-ws-left-cluster"
              aria-label="제품 전환 및 워크스페이스 내비게이션"
              style={
                { "--cowork-ws-sidebar-width": `${sidebarWidth}px` } as CSSProperties
              }
            >
              <div className="cowork-ws-left-upper">
                <WorkspaceAppRail
                  branding={branding}
                  apps={apps}
                  activeAppSlug={activeAppSlug}
                  isExploreActive={isExploreActive}
                />
                <WorkspaceSidebar
                  branding={branding}
                  user={user}
                  pathname={pathname}
                  rooms={rooms}
                  onOpenSearch={openSearch}
                  onOpenNewRoom={openNewRoom}
                  onOpenRoomSettings={requestRoomSettings}
                  onLogout={handleLogout}
                />
              </div>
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
              />
            </aside>
          )}

          <div className="cowork-ws-body">
            <main
              id="cowork-main-content"
              tabIndex={-1}
              className="cowork-ws-main"
              data-hkui-transition-content=""
            >
              {children}
            </main>

            {inboxOpen ? (
              <InboxPanel
                mode="panel"
                overlay={
                  !(
                    pathname === "/" ||
                    pathname === "/messages" ||
                    pathname.startsWith("/messages/")
                  )
                }
                onClose={() => setInboxOpen(false)}
              />
            ) : null}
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
  );
}
