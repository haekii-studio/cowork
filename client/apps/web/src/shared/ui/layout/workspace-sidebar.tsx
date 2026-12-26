import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import {
  getBackgroundUnreadTotal,
  useHostCatalogState,
} from "@/features/hosts/host-catalog-store";
import { HostSwitcherMenuSection } from "@/features/hosts/host-switcher";
import { resolveRoomPref } from "@/features/messaging/room-prefs-adapter";
import {
  getPendingUpdateSummary,
  useDesktopUpdaterState,
} from "@/features/updater/desktop-updater-store";
import type { ChatRoomSummaryView, PublicBrandingView, UserView } from "@/shared/api/types";
import { getHostStorageItem, setHostStorageItem } from "@/shared/lib/host-storage";
import { isAdminRole } from "@/shared/lib/permissions";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import type { NewRoomInitialMode } from "./workspace-shell-context";

const CHANNELS_EXPANDED_KEY = "cowork:sb:channels-expanded";
const DMS_EXPANDED_KEY = "cowork:sb:dms-expanded";

interface WorkspaceSidebarProps {
  branding: PublicBrandingView;
  user: UserView;
  pathname: string;
  rooms: readonly ChatRoomSummaryView[];
  onOpenSearch: () => void;
  onOpenNewRoom: (mode: NewRoomInitialMode) => void;
  onOpenRoomSettings: (roomId: string) => void;
  onLogout: () => Promise<void>;
}

/**
 * UI v2 워크스페이스 232px 사이드바 (0px 정렬 규약 100% 준수).
 * - 단일 .cowork-sb-scroll 스크롤 컨테이너로 조직 · 채널 · 그룹 · 다이렉트 메시지를 묶어 거터 밀림을 제거합니다.
 * - 모든 행 px-2, 좌측 아이콘/쉐브론 w-5 h-5 래퍼 + gap-2.
 * - 우측 슬롯 교체: 호버/활성 시 .cowork-sb-trail 숨김 → .cowork-sb-gear(w-5 h-5)가 동일 슬롯을 대체합니다.
 */
export function WorkspaceSidebar({
  branding,
  user,
  pathname,
  rooms,
  onOpenSearch,
  onOpenNewRoom,
  onOpenRoomSettings,
  onLogout,
}: WorkspaceSidebarProps) {
  const { crew } = useCoworkTheme();
  const { catalog, backgroundState } = useHostCatalogState();
  const updaterSnapshot = useDesktopUpdaterState();
  const pendingUpdates = getPendingUpdateSummary(updaterSnapshot);
  const bgUnreadTotal = getBackgroundUnreadTotal(backgroundState, catalog.activeConnectionId);
  const isAdmin = isAdminRole(user.role);

  const [channelsOpen, setChannelsOpen] = useState(
    () => getHostStorageItem(CHANNELS_EXPANDED_KEY) !== "0",
  );
  const [dmsOpen, setDmsOpen] = useState(
    () => getHostStorageItem(DMS_EXPANDED_KEY) !== "0",
  );
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const wsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!wsMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (wsMenuRef.current && !wsMenuRef.current.contains(ev.target as Node)) {
        setWsMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [wsMenuOpen]);

  const activeRoomId = useMemo(() => {
    if (!pathname.startsWith("/messages/")) return null;
    const rest = pathname.slice("/messages/".length).split(/[/?#]/)[0];
    return rest || null;
  }, [pathname]);

  const isOrgActive = pathname === "/org" || pathname.startsWith("/org/");

  const { channelGroupRooms, dmRooms, channelUnreadSum, dmUnreadSum } = useMemo(() => {
    const channels: ChatRoomSummaryView[] = [];
    const dms: ChatRoomSummaryView[] = [];
    let chUnread = 0;
    let dmUnread = 0;

    for (const room of rooms) {
      const pref = resolveRoomPref(room);
      if (pref.hidden || pref.archived) continue;
      if (room.kind === "group") {
        channels.push(room);
        if (pref.notifyMode !== "mute") chUnread += room.unreadCount;
      } else {
        dms.push(room);
        if (pref.notifyMode !== "mute") dmUnread += room.unreadCount;
      }
    }

    return {
      channelGroupRooms: channels,
      dmRooms: dms,
      channelUnreadSum: chUnread,
      dmUnreadSum: dmUnread,
    };
  }, [rooms]);

  const toggleChannels = () => {
    setChannelsOpen((prev) => {
      const next = !prev;
      setHostStorageItem(CHANNELS_EXPANDED_KEY, next ? "1" : "0");
      return next;
    });
  };

  const toggleDms = () => {
    setDmsOpen((prev) => {
      const next = !prev;
      setHostStorageItem(DMS_EXPANDED_KEY, next ? "1" : "0");
      return next;
    });
  };

  return (
    <nav className="cowork-ws-sidebar" aria-label="워크스페이스 내비게이션">
      <div ref={wsMenuRef} className="relative flex items-center justify-between px-2 h-14 shrink-0">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 min-w-0 -ml-1 px-1 py-1 rounded-[6px] hover:bg-neutral-normal/45 transition-colors"
          aria-expanded={wsMenuOpen}
          aria-haspopup="menu"
          onClick={() => setWsMenuOpen((prev) => !prev)}
        >
          <span className="text-[14.5px] font-semibold tracking-[-0.02em] text-normal truncate">
            {branding.name}
          </span>
          {bgUnreadTotal > 0 ? (
            <span
              className="min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums shrink-0"
              aria-label={`다른 서버 미읽음 알림 ${bgUnreadTotal}건`}
            >
              {bgUnreadTotal > 99 ? "99+" : bgUnreadTotal}
            </span>
          ) : null}
          <Icon name="chevron-down" size={13} className="text-quiet" />
        </button>

        {wsMenuOpen ? (
          <div
            className="absolute left-0 top-12 z-40 min-w-[232px] w-[min(280px,calc(100%-4px))] cowork-menu-popover"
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
              to="/explore"
              className="cowork-menu-item"
              role="menuitem"
              onClick={() => setWsMenuOpen(false)}
            >
              <Icon name="compass" size={15} className="text-quiet" />
              <span>제품 · 스킬 · MCP 탐색</span>
            </Link>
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

      <button
        type="button"
        className="w-full h-8 px-2 mb-3.5 rounded-[8px] bg-neutral-normal/40 hover:bg-neutral-normal/65 text-quiet flex items-center justify-between transition-colors shrink-0"
        aria-label="빠른 검색 열기"
        onClick={onOpenSearch}
      >
        <span className="inline-flex items-center gap-2 text-[12.5px]">
          <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
            <Icon name="search" size={14} />
          </span>
          <span>빠른 검색</span>
        </span>
        <kbd className="font-mono text-[10.5px] px-1.5 py-[1px] rounded-[4px] bg-surface/80 border border-surface/80 text-quiet">
          Ctrl K
        </kbd>
      </button>

      <div className="flex-1 min-h-0 cowork-sb-scroll flex flex-col">
        {/* 상단 고정 단일 축: 조직 (sprout) */}
        <div className="flex flex-col gap-0.5 mb-4">
          <Link
            to="/org"
            className={`h-[32px] px-2 rounded-[6px] flex items-center gap-2 text-[13px] transition-colors ${
              isOrgActive
                ? "bg-neutral-normal text-normal font-semibold"
                : "text-quiet font-medium hover:bg-neutral-normal/45 hover:text-normal"
            }`}
            aria-current={isOrgActive ? "page" : undefined}
          >
            <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
              <Icon name="sprout" variant={isOrgActive ? "duotone" : "linear"} size={16} />
            </span>
            <span>조직</span>
          </Link>
        </div>

        {/* 채널 · 그룹 아코디언 */}
        <div className="flex items-center justify-between h-[26px] px-2 mb-0.5">
          <button
            type="button"
            aria-expanded={channelsOpen}
            className="cowork-sb-acc-btn inline-flex items-center gap-2 min-w-0 py-0.5 px-0 rounded-[5px] text-[11px] font-semibold tracking-[0.02em] text-quiet hover:text-normal"
            onClick={toggleChannels}
          >
            <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
              <Icon name="chevron-down" size={12} className="cowork-sb-chev" />
            </span>
            <span>채널 · 그룹</span>
            {!channelsOpen && channelUnreadSum > 0 ? (
              <span className="ml-1 min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                {channelUnreadSum > 99 ? "99+" : channelUnreadSum}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className="w-5 h-5 rounded-[5px] inline-flex items-center justify-center text-quiet hover:bg-neutral-normal/45 hover:text-normal shrink-0"
            aria-label="채널 또는 그룹 만들기"
            title="채널 또는 그룹 만들기"
            onClick={() => onOpenNewRoom("channel")}
          >
            <Icon name="add-circle" size={13} />
          </button>
        </div>

        {channelsOpen ? (
          <div className="flex flex-col gap-0.5 mb-4">
            {channelGroupRooms.length === 0 ? (
              <button
                type="button"
                className="h-[32px] px-2 rounded-[6px] flex items-center gap-2 text-[12.5px] text-quiet hover:bg-neutral-normal/45 hover:text-normal"
                onClick={() => onOpenNewRoom("channel")}
              >
                <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
                  <Icon name="hashtag" size={14} />
                </span>
                <span className="truncate">첫 채널 만들기</span>
              </button>
            ) : (
              channelGroupRooms.map((room) => {
                const active = activeRoomId === room.id;
                const pref = resolveRoomPref(room);
                const roomType = pref.roomType ?? "channel_public";
                const isMuted = pref.notifyMode === "mute";
                return (
                  <div
                    key={room.id}
                    className={`cowork-sb-row flex items-center h-[32px] px-2 rounded-[6px] gap-1.5 text-[13px] transition-colors ${
                      active
                        ? "bg-neutral-normal text-normal font-semibold"
                        : "text-quiet hover:bg-neutral-normal/45 hover:text-normal"
                    }`}
                    data-active={active ? "true" : "false"}
                  >
                    <Link
                      to="/messages/$roomId"
                      params={{ roomId: room.id }}
                      className="flex items-center gap-2 min-w-0 flex-1 h-full"
                      aria-current={active ? "page" : undefined}
                    >
                      <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
                        {roomType === "channel_private" ? (
                          <Icon
                            name="lock"
                            variant={active ? "duotone" : "linear"}
                            size={14}
                          />
                        ) : roomType === "group" ? (
                          <Icon
                            name="users"
                            variant={active ? "duotone" : "linear"}
                            size={15}
                          />
                        ) : (
                          <Icon
                            name="hashtag"
                            variant={active ? "duotone" : "linear"}
                            size={15}
                          />
                        )}
                      </span>
                      <span className="truncate">{room.title}</span>
                    </Link>

                    {!isMuted && room.unreadCount > 0 ? (
                      <span className="cowork-sb-trail min-w-[20px] h-[18px] px-1 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums shrink-0">
                        {room.unreadCount > 99 ? "99+" : room.unreadCount}
                      </span>
                    ) : roomType === "group" ? (
                      <span className="cowork-sb-trail w-5 h-5 inline-flex items-center justify-center text-[11px] text-quiet/75 font-normal tabular-nums shrink-0">
                        {room.memberCount}
                      </span>
                    ) : null}

                    <button
                      type="button"
                      className="cowork-sb-gear w-5 h-5 rounded-[5px] items-center justify-center text-quiet shrink-0"
                      aria-label={`${room.title} 대화 설정`}
                      title={roomType === "group" ? "그룹 대화 설정" : "채널 설정"}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenRoomSettings(room.id);
                      }}
                    >
                      <Icon name="settings" size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="mb-3" />
        )}

        {/* 다이렉트 메시지 아코디언 */}
        <div className="flex items-center justify-between h-[26px] px-2 mb-0.5">
          <button
            type="button"
            aria-expanded={dmsOpen}
            className="cowork-sb-acc-btn inline-flex items-center gap-2 min-w-0 py-0.5 px-0 rounded-[5px] text-[11px] font-semibold tracking-[0.02em] text-quiet hover:text-normal"
            onClick={toggleDms}
          >
            <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
              <Icon name="chevron-down" size={12} className="cowork-sb-chev" />
            </span>
            <span>다이렉트 메시지</span>
            {!dmsOpen && dmUnreadSum > 0 ? (
              <span className="ml-1 min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                {dmUnreadSum > 99 ? "99+" : dmUnreadSum}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className="w-5 h-5 rounded-[5px] inline-flex items-center justify-center text-quiet hover:bg-neutral-normal/45 hover:text-normal shrink-0"
            aria-label="새 메시지 시작"
            title="새 메시지 시작"
            onClick={() => onOpenNewRoom("dm")}
          >
            <Icon name="add-circle" size={13} />
          </button>
        </div>

        {dmsOpen ? (
          <div className="flex flex-col gap-0.5 pb-2">
            {dmRooms.map((room) => {
              const active = activeRoomId === room.id;
              const isAgent = room.kind === "bot_dm";
              const pref = resolveRoomPref(room);
              const isMuted = pref.notifyMode === "mute";
              const memberAvatar = !isAgent
                ? avatarPresetDataUri({ crew, seed: room.peerUserId ?? room.id })
                : "";

              return (
                <div
                  key={room.id}
                  className={`cowork-sb-row flex items-center h-[32px] px-2 rounded-[6px] gap-1.5 text-[13px] transition-colors ${
                    active
                      ? "bg-neutral-normal text-normal font-semibold"
                      : "text-quiet hover:bg-neutral-normal/45 hover:text-normal"
                  }`}
                  data-active={active ? "true" : "false"}
                >
                  <Link
                    to="/messages/$roomId"
                    params={{ roomId: room.id }}
                    className="flex items-center gap-2 min-w-0 flex-1 h-full"
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
                      {isAgent ? (
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-[5px] bg-surface-lowered border border-surface/80 overflow-hidden shrink-0">
                          <BotAvatar
                            shape={room.avatarShape ?? "robot"}
                            color={room.avatarColor ?? "blue"}
                            avatarUrl={room.avatarUrl}
                            size="xs"
                            className="!w-4 !h-4"
                          />
                        </span>
                      ) : (
                        <span className="relative inline-flex items-center justify-center w-5 h-5 shrink-0">
                          <img
                            src={memberAvatar}
                            alt=""
                            className="w-5 h-5 rounded-full object-cover bg-surface"
                          />
                          <span
                            className="absolute -bottom-[1px] -right-[1px] w-[9px] h-[9px] rounded-full bg-success border-[1.5px] border-[var(--hkui-sys-color-surface-lowered)]"
                            aria-hidden="true"
                          />
                        </span>
                      )}
                    </span>
                    <span className="truncate">{room.title}</span>
                  </Link>

                  {!isMuted && room.unreadCount > 0 ? (
                    <span className="cowork-sb-trail min-w-[20px] h-[18px] px-1 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums shrink-0">
                      {room.unreadCount > 99 ? "99+" : room.unreadCount}
                    </span>
                  ) : isAgent ? (
                    <span className="cowork-sb-trail w-5 h-5 inline-flex items-center justify-center shrink-0">
                      <span className="cowork-ai-tag-compact" aria-label="에이전트">
                        AI
                      </span>
                    </span>
                  ) : null}

                  <button
                    type="button"
                    className="cowork-sb-gear w-5 h-5 rounded-[5px] items-center justify-center text-quiet shrink-0"
                    aria-label={
                      isAgent ? `${room.title} 에이전트 대화 설정` : `${room.title} 대화 설정`
                    }
                    title={isAgent ? "에이전트 대화 설정" : "대화 설정"}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenRoomSettings(room.id);
                    }}
                  >
                    <Icon name="settings" size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </nav>
  );
}
