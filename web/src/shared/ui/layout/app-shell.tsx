import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { NewRoomDialog } from "@/features/messaging/new-room-dialog";
import {
  updateRoomPref,
  type RoomKindOverride,
} from "@/features/messaging/room-prefs-adapter";
import { InboxPanel } from "@/features/workspace/inbox-panel";
import { UserDock } from "@/features/workspace/user-dock";
import { WorkspaceAppRail } from "@/features/workspace/workspace-app-rail";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { ChatRoomKind, UserView } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { Icon } from "@/shared/ui/icon";
import { CommandSearchModal } from "./command-search-modal";
import { spaceOf } from "./nav";
import { PageChromeProvider } from "./page-chrome";
import { PhoneBar } from "./phone-bar";
import { SettingsShell } from "./settings-shell";
import {
  WorkspaceShellProvider,
  type NewRoomInitialMode,
  type RoomSettingsRequest,
} from "./workspace-shell-context";
import { WorkspaceSidebar } from "./workspace-sidebar";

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

  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [newRoomState, setNewRoomState] = useState<{
    open: boolean;
    mode: NewRoomInitialMode;
  }>({ open: false, mode: "dm" });
  const [roomSettingsRequest, setRoomSettingsRequest] =
    useState<RoomSettingsRequest | null>(null);
  const settingsNonceRef = useRef(0);

  const isAdmin = isAdminRole(user.role);
  const space = spaceOf(pathname);

  const activeAppSlug = useMemo(() => {
    if (!pathname.startsWith("/apps/")) return null;
    const slug = pathname.slice("/apps/".length).split(/[/?#]/)[0];
    return slug || null;
  }, [pathname]);

  const isFullbleedExternalApp = Boolean(activeAppSlug);
  const isExploreActive = pathname === "/explore";

  const appsQuery = useQuery({
    queryKey: denQueryKeys.apps,
    queryFn: () => denApi.apps.list(),
    staleTime: 30_000,
    enabled: space === "workspace",
  });

  const roomsQuery = useQuery({
    queryKey: denQueryKeys.messagingRooms,
    queryFn: () => denApi.messaging.listRooms(),
    staleTime: 10_000,
    enabled: space === "workspace",
  });

  const directoryQuery = useQuery({
    queryKey: denQueryKeys.messagingDirectory,
    queryFn: () => denApi.messaging.directory(),
    staleTime: 30_000,
    enabled: space === "workspace" && newRoomState.open,
  });

  const notifSummaryQuery = useQuery({
    queryKey: denQueryKeys.notifications(false),
    queryFn: () => denApi.notifications.list({ limit: 20 }),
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
    await denApi.auth.logout();
    queryClient.removeQueries({ queryKey: denQueryKeys.me });
    toast.show({ title: "로그아웃했어요.", color: "neutral" });
    await navigate({ to: "/login" });
  }, [navigate, queryClient, toast]);

  const createRoomMutation = useMutation({
    mutationFn: (payload: {
      kind: ChatRoomKind;
      targetUserId?: string;
      targetBotId?: string;
      name?: string;
      description?: string;
      memberUserIds?: string[];
      memberBotIds?: string[];
    }) => denApi.messaging.createOrOpenRoom(payload),
    onSuccess: async (detail) => {
      try {
        const pendingType = window.sessionStorage.getItem("coop:last-created-room-type");
        if (
          pendingType === "channel_public" ||
          pendingType === "channel_private" ||
          pendingType === "group"
        ) {
          updateRoomPref(detail.id, { roomType: pendingType as RoomKindOverride });
          window.sessionStorage.removeItem("coop:last-created-room-type");
        }
      } catch {
        // 무시
      }
      await queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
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
          className="den-header-icon-btn"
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
    pathname !== "/search" &&
    !(pathname.startsWith("/messages/") && pathname.length > "/messages/".length);

  return (
    <WorkspaceShellProvider value={shellCtxValue}>
      <PageChromeProvider value={chromeValue}>
        <div className="coop-ws-shell">
          <a href="#den-main-content" className="den-skip-link">
            본문으로 건너뛰기
          </a>

          {isFullbleedExternalApp ? (
            <aside className="coop-ws-app-rail-solo" aria-label="연결 제품 전환 및 내 계정">
              <div className="flex flex-col items-center gap-2">
                <WorkspaceAppRail
                  branding={branding}
                  apps={apps}
                  activeAppSlug={activeAppSlug}
                  isExploreActive={false}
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
              className="coop-ws-left-cluster"
              aria-label="제품 전환 및 워크스페이스 내비게이션"
            >
              <div className="coop-ws-left-upper">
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
            </aside>
          )}

          <div className="coop-ws-body">
            <main id="den-main-content" tabIndex={-1} className="coop-ws-main">
              {children}
            </main>

            {inboxOpen ? (
              <InboxPanel
                mode="panel"
                overlay={!(pathname === "/messages" || pathname.startsWith("/messages/"))}
                onClose={() => setInboxOpen(false)}
              />
            ) : null}
          </div>

          <PhoneBar
            pathname={pathname}
            floating={showPhoneBar}
            unreadNotificationCount={unreadNotificationCount}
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
