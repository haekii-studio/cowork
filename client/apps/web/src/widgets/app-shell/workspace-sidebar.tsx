import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button, Divider } from "@haekii-studio/ui-react";
import { resolveRoomPref } from "@/features/messaging";
import {
  PersonalSidebarPrefsDialog,
  TeamSidebarDefaultsDialog,
} from "@/features/plugins";
import { PRESENCE_META } from "@/features/workspace/presence-adapter";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { AppSummaryView, ChatRoomSummaryView } from "@/shared/api/types";
import { getHostStorageItem, setHostStorageItem } from "@/shared/lib/host-storage";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import {
  CollapseChevronsIcon,
  PluginGridIcon,
  SidebarDisclosureCaretIcon,
} from "@/shared/ui/shell-icons";
import { UserAvatar } from "@/shared/ui/user-avatar";
import type { NewRoomInitialMode } from "@/shared/ui/layout/workspace-shell-context";

const PLUGINS_EXPANDED_KEY = "cowork:sb:plugins-expanded";
const CHANNELS_EXPANDED_KEY = "cowork:sb:channels-expanded";
const DMS_EXPANDED_KEY = "cowork:sb:dms-expanded";

interface WorkspaceSidebarProps {
  pathname: string;
  apps: readonly AppSummaryView[];
  activeAppSlug: string | null;
  activeRoomId?: string | null;
  rooms: readonly ChatRoomSummaryView[];
  canManagePlugins?: boolean;
  onOpenNewRoom: (mode: NewRoomInitialMode) => void;
  onOpenRoomSettings: (roomId: string) => void;
}

/**
 * UI v2 단일 268px 워크스페이스 사이드바 (SH-1 Inset · SH-2 Flat).
 * - 기존 56px 좌측 제품 전환 레일을 폐기하고 상단 40px 통합 바와 1:1 결합했습니다.
 * - 플러그인(사각형3+`+`, 원형 `v/^` 접기, solid `⋮`, 화면 제공 플러그인 노출) → 빌더
 *   → 중앙 짧은 물결 구분선 → 멤버(`sticker-smile-square`) → 채널 → 다이렉트 메시지.
 */
export function WorkspaceSidebar({
  pathname,
  apps,
  activeAppSlug,
  activeRoomId: propActiveRoomId = null,
  rooms,
  canManagePlugins = false,
  onOpenNewRoom,
  onOpenRoomSettings,
}: WorkspaceSidebarProps) {
  const isMobile = useIsMobile();
  const [pluginsOpen, setPluginsOpen] = useState(
    () => getHostStorageItem(PLUGINS_EXPANDED_KEY) !== "0",
  );
  const [channelsOpen, setChannelsOpen] = useState(
    () => getHostStorageItem(CHANNELS_EXPANDED_KEY) !== "0",
  );
  const [dmsOpen, setDmsOpen] = useState(
    () => getHostStorageItem(DMS_EXPANDED_KEY) !== "0",
  );
  const [pluginMenuOpen, setPluginMenuOpen] = useState(false);
  const [personalPrefsOpen, setPersonalPrefsOpen] = useState(false);
  const [teamDefaultsOpen, setTeamDefaultsOpen] = useState(false);
  const pluginMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pluginMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (pluginMenuRef.current && !pluginMenuRef.current.contains(ev.target as Node)) {
        setPluginMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setPluginMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pluginMenuOpen]);

  const activeRoomId = useMemo(() => {
    if (pathname.startsWith("/messages/")) {
      const rest = pathname.slice("/messages/".length).split(/[/?#]/)[0];
      return rest || null;
    }
    if (pathname === "/" && !isMobile) {
      return propActiveRoomId ?? rooms[0]?.id ?? null;
    }
    return null;
  }, [pathname, isMobile, propActiveRoomId, rooms]);

  const isPluginsActive =
    !activeAppSlug &&
    (pathname === "/plugins" || pathname.startsWith("/plugins/"));
  const isCalendarActive = pathname === "/calendar" || pathname.startsWith("/calendar/");
  const isMembersActive = pathname === "/org" || pathname.startsWith("/org/");
  const isKnowledgeActive = pathname === "/knowledge" || pathname.startsWith("/knowledge/");

  const exposedPlugins = useMemo(
    () =>
      apps
        .filter(
          (app) =>
            app.approvalStatus !== "pending_install" &&
            app.effectiveSidebarVisible !== false,
        )
        .sort((a, b) => {
          const oa = a.effectiveSidebarOrder ?? a.teamSidebarOrder ?? 100;
          const ob = b.effectiveSidebarOrder ?? b.teamSidebarOrder ?? 100;
          if (oa !== ob) return oa - ob;
          return a.title.localeCompare(b.title, "ko");
        }),
    [apps],
  );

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

  const togglePlugins = () => {
    setPluginsOpen((prev) => {
      const next = !prev;
      setHostStorageItem(PLUGINS_EXPANDED_KEY, next ? "1" : "0");
      return next;
    });
  };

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
      <div className="flex-1 min-h-0 cowork-sb-scroll flex flex-col pt-1.5">
        {/* 상단 축: 플러그인 + 화면 제공 플러그인 노출 + 빌더 */}
        <div className="flex flex-col gap-0.5">
          <div
            ref={pluginMenuRef}
            className={`relative cowork-sb-nav-item h-[32px] px-2 rounded-[8px] flex items-center justify-between text-[13px] transition-colors ${
              isPluginsActive
                ? "bg-surface-selected text-normal font-semibold"
                : "text-normal font-medium"
            }`}
            aria-current={isPluginsActive ? "page" : undefined}
          >
            <Link
              to="/plugins"
              className="flex items-center gap-2.5 min-w-0 flex-1 h-full"
              aria-current={isPluginsActive ? "page" : undefined}
            >
              <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
                <PluginGridIcon size={16} />
              </span>
              <span className="truncate">플러그인</span>
            </Link>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                className="w-5 h-5 rounded-full bg-neutral-quiet hover:bg-surface-active flex items-center justify-center text-normal transition-colors cursor-pointer"
                aria-expanded={pluginsOpen}
                aria-label={pluginsOpen ? "플러그인 접기" : "플러그인 펼치기"}
                title={pluginsOpen ? "플러그인 접기" : "플러그인 펼치기"}
                onClick={togglePlugins}
              >
                <CollapseChevronsIcon size={12} collapsed={!pluginsOpen} />
              </button>
              <button
                type="button"
                className="w-5 h-5 rounded-[6px] hover:bg-surface-active flex items-center justify-center text-quiet hover:text-normal transition-colors cursor-pointer"
                aria-haspopup="menu"
                aria-expanded={pluginMenuOpen}
                aria-label="플러그인 더보기"
                title="플러그인 더보기"
                onClick={() => setPluginMenuOpen((prev) => !prev)}
              >
                <Icon name="menu-dots-vertical" variant="solid" size={13} />
              </button>
            </div>

            {pluginMenuOpen ? (
              <div
                className="cowork-menu-popover absolute right-0 top-9 z-40 min-w-[192px]"
                role="menu"
                aria-label="플러그인 메뉴"
              >
                <Link
                  to="/plugins"
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setPluginMenuOpen(false)}
                >
                  <Icon name="widget-4" size={15} className="text-quiet" />
                  <span>플러그인 전체 보기</span>
                </Link>
                <button
                  type="button"
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => {
                    setPluginMenuOpen(false);
                    setPersonalPrefsOpen(true);
                  }}
                >
                  <Icon name="sliders" size={15} className="text-quiet" />
                  <span>내 사이드바 정리</span>
                </button>
                {canManagePlugins ? (
                  <button
                    type="button"
                    className="cowork-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setPluginMenuOpen(false);
                      setTeamDefaultsOpen(true);
                    }}
                  >
                    <Icon name="layout-list" size={15} className="text-quiet" />
                    <span>팀 기본 순서 설정</span>
                  </button>
                ) : null}
                <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" />
                <Link
                  to="/builder"
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setPluginMenuOpen(false)}
                >
                  <Icon name="layers" size={15} className="text-quiet" />
                  <span>에이전틱 빌더</span>
                </Link>
              </div>
            ) : null}
          </div>

          {pluginsOpen && exposedPlugins.length > 0 ? (
            <>
              {exposedPlugins.map((app) => {
                const active = activeAppSlug === app.slug;
                return (
                  <Link
                    key={app.slug}
                    to="/apps/$slug"
                    params={{ slug: app.slug }}
                    className={`cowork-sb-nav-item h-[32px] px-2 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
                      active
                        ? "bg-surface-selected text-normal font-semibold"
                        : "text-quiet font-medium"
                    }`}
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
                      <span className="w-4 h-4 rounded-[5px] bg-surface border border-surface inline-flex items-center justify-center overflow-hidden">
                        {app.iconUrl ? (
                          <img
                            src={resolveHostAssetUrl(app.iconUrl)}
                            alt=""
                            className="w-3.5 h-3.5 object-contain"
                          />
                        ) : (
                          <span className="text-[9.5px] font-semibold leading-none text-normal select-none">
                            {app.title.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="truncate">{app.title}</span>
                  </Link>
                );
              })}
            </>
          ) : null}
        </div>

        {/* 구분선 */}
        <div className="px-2 my-3 shrink-0">
          <Divider />
        </div>

        {/* 워크스페이스 섹션 라벨 + 캘린더 + 멤버 (sticker-smile-square) */}
        <div className="h-[26px] px-2 mb-0.5 flex items-center text-[12px] font-medium text-quiet">
          워크스페이스
        </div>
        <div className="flex flex-col gap-0.5 mb-3">
          <Link
            to="/calendar"
            className={`cowork-sb-nav-item h-[32px] px-2 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
              isCalendarActive
                ? "bg-surface-selected text-normal font-semibold"
                : "text-quiet font-medium"
            }`}
            aria-current={isCalendarActive ? "page" : undefined}
          >
            <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
              <Icon
                name="calendar"
                variant={isCalendarActive ? "duotone" : "linear"}
                size={16}
              />
            </span>
            <span className="truncate">캘린더</span>
          </Link>
          <Link
            to="/org"
            className={`cowork-sb-nav-item h-[32px] px-2 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
              isMembersActive
                ? "bg-surface-selected text-normal font-semibold"
                : "text-quiet font-medium"
            }`}
            aria-current={isMembersActive ? "page" : undefined}
          >
            <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
              <Icon
                name="sticker-smile-square"
                variant={isMembersActive ? "duotone" : "linear"}
                size={16}
              />
            </span>
            <span className="truncate">멤버</span>
          </Link>
          <Link
            to="/knowledge"
            className={`cowork-sb-nav-item h-[32px] px-2 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
              isKnowledgeActive
                ? "bg-surface-selected text-normal font-semibold"
                : "text-quiet font-medium"
            }`}
            aria-current={isKnowledgeActive ? "page" : undefined}
          >
            <span className="w-5 h-5 inline-flex items-center justify-center shrink-0">
              <Icon
                name="database"
                variant={isKnowledgeActive ? "duotone" : "linear"}
                size={16}
              />
            </span>
            <span className="truncate">지식베이스</span>
          </Link>
        </div>

        {/* 채널 아코디언 */}
        <div className="group flex items-center justify-between h-[calc(1.75rem*var(--hkui-sys-scale-field))] pl-2 pr-0 mb-0.5 rounded-[7px] hover:bg-surface-hover transition-colors">
          <button
            type="button"
            aria-expanded={channelsOpen}
            className="cowork-sb-acc-btn flex-1 min-w-0 h-full inline-flex items-center gap-1.5 text-[12px] font-medium text-quiet group-hover:text-normal cursor-pointer text-left"
            onClick={toggleChannels}
          >
            <span>채널</span>
            <SidebarDisclosureCaretIcon
              size={8}
              className="cowork-sb-chev opacity-75 shrink-0"
            />
            {!channelsOpen && channelUnreadSum > 0 ? (
              <span className="ml-1 min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                {channelUnreadSum > 99 ? "99+" : channelUnreadSum}
              </span>
            ) : null}
          </button>
          <Button
            type="button"
            variant="plain"
            size="s"
            className="w-[calc(1.75rem*var(--hkui-sys-scale-field))] !p-0 text-quiet hover:text-normal shrink-0"
            aria-label="채널 만들기"
            title="채널 만들기"
            onClick={() => onOpenNewRoom("channel")}
          >
            <Icon name="plus" size={14} />
          </Button>
        </div>

        {channelsOpen ? (
          <div className="flex flex-col gap-0.5 mb-3">
            {channelGroupRooms.length === 0 ? (
              <button
                type="button"
                className="cowork-sb-row h-[32px] px-2 rounded-[8px] flex items-center gap-2 text-[12.5px] text-quiet"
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
                    className={`cowork-sb-row flex items-center h-[32px] px-2 rounded-[8px] gap-1.5 text-[13px] transition-colors ${
                      active
                        ? "bg-surface-selected text-normal font-semibold"
                        : "text-quiet"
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
                      className="cowork-sb-gear w-5 h-5 rounded-[5px] items-center justify-center text-quiet shrink-0 cursor-pointer"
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
          <div className="mb-2" />
        )}

        {/* 다이렉트 메시지 아코디언 */}
        <div className="group flex items-center justify-between h-[calc(1.75rem*var(--hkui-sys-scale-field))] pl-2 pr-0 mb-0.5 rounded-[7px] hover:bg-surface-hover transition-colors">
          <button
            type="button"
            aria-expanded={dmsOpen}
            className="cowork-sb-acc-btn flex-1 min-w-0 h-full inline-flex items-center gap-1.5 text-[12px] font-medium text-quiet group-hover:text-normal cursor-pointer text-left"
            onClick={toggleDms}
          >
            <span>다이렉트 메시지</span>
            <SidebarDisclosureCaretIcon
              size={8}
              className="cowork-sb-chev opacity-75 shrink-0"
            />
            {!dmsOpen && dmUnreadSum > 0 ? (
              <span className="ml-1 min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                {dmUnreadSum > 99 ? "99+" : dmUnreadSum}
              </span>
            ) : null}
          </button>
          <Button
            type="button"
            variant="plain"
            size="s"
            className="w-[calc(1.75rem*var(--hkui-sys-scale-field))] !p-0 text-quiet hover:text-normal shrink-0"
            aria-label="새 메시지 시작"
            title="새 메시지 시작"
            onClick={() => onOpenNewRoom("dm")}
          >
            <Icon name="plus" size={14} />
          </Button>
        </div>

        {dmsOpen ? (
          <div className="flex flex-col gap-0.5 pb-2">
            {dmRooms.map((room) => {
              const active = activeRoomId === room.id;
              const isAgent = room.kind === "bot_dm";
              const pref = resolveRoomPref(room);
              const isMuted = pref.notifyMode === "mute";

              return (
                <div
                  key={room.id}
                  className={`cowork-sb-row flex items-center h-[32px] px-2 rounded-[8px] gap-1.5 text-[13px] transition-colors ${
                    active
                      ? "bg-surface-selected text-normal font-semibold"
                      : "text-quiet"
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
                        <BotAvatar
                          shape={room.avatarShape}
                          color={room.avatarColor}
                          avatarStyle={room.avatarStyle}
                          avatarUrl={room.avatarUrl}
                          dominantColor={room.avatarDominantColor}
                          size="xs"
                          className="!w-5 !h-5 !rounded-[6px]"
                        />
                      ) : (
                        <UserAvatar
                          seed={room.peerUserId ?? room.id}
                          member={room.avatarShape}
                          avatarStyle={room.avatarStyle}
                          bgColor={room.avatarColor}
                          avatarUrl={room.avatarUrl}
                          dominantColor={room.avatarDominantColor}
                          size={20}
                          presenceColor={
                            room.peerPresenceStatus && room.peerPresenceStatus !== "offline"
                              ? PRESENCE_META[room.peerPresenceStatus].color
                              : undefined
                          }
                          presenceBorderColor="var(--hkui-sys-color-surface-lowered)"
                        />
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
                    className="cowork-sb-gear w-5 h-5 rounded-[5px] items-center justify-center text-quiet shrink-0 cursor-pointer"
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

      <PersonalSidebarPrefsDialog
        open={personalPrefsOpen}
        apps={apps}
        onClose={() => setPersonalPrefsOpen(false)}
      />

      {canManagePlugins ? (
        <TeamSidebarDefaultsDialog
          open={teamDefaultsOpen}
          apps={apps}
          onClose={() => setTeamDefaultsOpen(false)}
        />
      ) : null}
    </nav>
  );
}
