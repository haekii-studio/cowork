import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { clearActiveHostCredential } from "@/features/hosts/host-catalog-store";
import { NewRoomDialog } from "@/features/messaging/new-room-dialog";
import { InboxPanel } from "@/features/workspace/inbox-panel";
import { UserDock } from "@/features/workspace/user-dock";
import { WorkspaceAppRail } from "@/features/workspace/workspace-app-rail";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type { ChatRoomKind, ChatRoomType, UserView } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { isDesktopRuntime } from "@/shared/platform/runtime";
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

const SIDEBAR_STORAGE_KEY = "cowork:ws:sidebar-width";
const LEGACY_SIDEBAR_STORAGE_KEY = "coop:ws:sidebar-width";
const SIDEBAR_DEFAULT_WIDTH = 268;
const SIDEBAR_MIN_WIDTH = 216;
const SIDEBAR_MAX_WIDTH = 400;
const APP_RAIL_WIDTH = 56;

function clampSidebarWidth(raw: number): number {
  const safe = Number.isFinite(raw) ? raw : SIDEBAR_DEFAULT_WIDTH;
  const maxAllowed =
    typeof window !== "undefined"
      ? Math.min(
          SIDEBAR_MAX_WIDTH,
          Math.max(SIDEBAR_MIN_WIDTH, Math.floor(window.innerWidth * 0.42) - APP_RAIL_WIDTH),
        )
      : SIDEBAR_MAX_WIDTH;
  return Math.round(Math.min(maxAllowed, Math.max(SIDEBAR_MIN_WIDTH, safe)));
}

function readInitialSidebarWidth(): number {
  if (typeof window === "undefined") return SIDEBAR_DEFAULT_WIDTH;
  try {
    const raw =
      window.localStorage.getItem(SIDEBAR_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_SIDEBAR_STORAGE_KEY);
    if (!raw) return SIDEBAR_DEFAULT_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return SIDEBAR_DEFAULT_WIDTH;
    return clampSidebarWidth(parsed);
  } catch {
    return SIDEBAR_DEFAULT_WIDTH;
  }
}

function persistSidebarWidth(width: number): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(width));
  } catch {
    // 저장소 접근 불가 환경에서는 현재 세션 상태만 유지합니다.
  }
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

  const [searchOpen, setSearchOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [newRoomState, setNewRoomState] = useState<{
    open: boolean;
    mode: NewRoomInitialMode;
  }>({ open: false, mode: "dm" });
  const [roomSettingsRequest, setRoomSettingsRequest] =
    useState<RoomSettingsRequest | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  const resizeDragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(
    null,
  );
  const settingsNonceRef = useRef(0);

  useEffect(() => {
    sidebarWidthRef.current = sidebarWidth;
  }, [sidebarWidth]);

  useEffect(() => {
    const handleWindowResize = () => {
      setSidebarWidth((prev) => clampSidebarWidth(prev));
    };
    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, []);

  const handleResizerPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth: sidebarWidthRef.current,
    };
    setIsResizingSidebar(true);
  }, []);

  const handleResizerPointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = clampSidebarWidth(drag.startWidth + (e.clientX - drag.startX));
    sidebarWidthRef.current = next;
    setSidebarWidth(next);
  }, []);

  const finishSidebarResize = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resizeDragRef.current = null;
    setIsResizingSidebar(false);
    persistSidebarWidth(sidebarWidthRef.current);
  }, []);

  const handleResizerDoubleClick = useCallback(() => {
    const next = clampSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
    sidebarWidthRef.current = next;
    setSidebarWidth(next);
    persistSidebarWidth(next);
  }, []);

  const handleResizerKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (e.key === "ArrowLeft") {
      next = clampSidebarWidth(sidebarWidthRef.current - 16);
    } else if (e.key === "ArrowRight") {
      next = clampSidebarWidth(sidebarWidthRef.current + 16);
    } else if (e.key === "Home") {
      next = clampSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
    }
    if (next === null) return;
    e.preventDefault();
    sidebarWidthRef.current = next;
    setSidebarWidth(next);
    persistSidebarWidth(next);
  }, []);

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
    queryKey: coworkQueryKeys.notifications(false),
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
        <div
          className="cowork-ws-shell"
          data-dragging={isResizingSidebar ? "" : undefined}
        >
          <a href="#cowork-main-content" className="cowork-skip-link">
            본문으로 건너뛰기
          </a>

          {isFullbleedExternalApp ? (
            <aside className="cowork-ws-app-rail-solo" aria-label="연결 제품 전환 및 내 계정">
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
              className="cowork-ws-left-cluster"
              aria-label="제품 전환 및 워크스페이스 내비게이션"
              style={{ "--cowork-ws-sidebar-width": `${sidebarWidth}px` } as CSSProperties}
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
              <div
                className="cowork-ws-resizer"
                role="separator"
                aria-orientation="vertical"
                aria-label="사이드바 너비 조절"
                aria-valuemin={SIDEBAR_MIN_WIDTH}
                aria-valuemax={SIDEBAR_MAX_WIDTH}
                aria-valuenow={sidebarWidth}
                tabIndex={0}
                data-active={isResizingSidebar ? "" : undefined}
                title="드래그하여 너비 조절 (더블클릭 시 기본값)"
                onPointerDown={handleResizerPointerDown}
                onPointerMove={handleResizerPointerMove}
                onPointerUp={finishSidebarResize}
                onPointerCancel={finishSidebarResize}
                onDoubleClick={handleResizerDoubleClick}
                onKeyDown={handleResizerKeyDown}
              />
            </aside>
          )}

          <div className="cowork-ws-body">
            <main id="cowork-main-content" tabIndex={-1} className="cowork-ws-main">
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
