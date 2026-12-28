import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Spinner } from "@haekii-studio/ui-react";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { ChatRoomSummaryView, PublicBrandingView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { getHostStorageItem, setHostStorageItem } from "@/shared/lib/host-storage";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { UserAvatar } from "@/shared/ui/user-avatar";
import type { NewRoomInitialMode } from "@/shared/ui/layout/workspace-shell-context";
import { resolveRoomPref } from "./room-prefs-adapter";

const CHANNELS_EXPANDED_KEY = "cowork:sb:channels-expanded";
const DMS_EXPANDED_KEY = "cowork:sb:dms-expanded";

export interface HomeOrgSummary {
  memberCount: number;
  agentCount: number;
  teamCount: number;
}

interface RoomListPaneProps {
  branding: PublicBrandingView;
  rooms: ReadonlyArray<ChatRoomSummaryView>;
  orgSummary?: HomeOrgSummary | null;
  loading: boolean;
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string) => void;
  onOpenNewRoom: (mode?: NewRoomInitialMode) => void;
}

function DefaultWorkspaceMark() {
  return (
    <svg viewBox="0 0 28 28" width="16" height="16" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="10" height="10" rx="3.2" fill="currentColor" />
      <rect x="15" y="3" width="10" height="10" rx="5" fill="currentColor" opacity="0.68" />
      <rect x="3" y="15" width="10" height="10" rx="5" fill="currentColor" opacity="0.68" />
      <rect x="15" y="15" width="10" height="10" rx="3.2" fill="currentColor" />
    </svg>
  );
}

/**
 * 모바일 `/` 워크스페이스 홈 허브 (데스크톱 WorkspaceSidebar의 모바일판).
 * 상단 워크스페이스 이름 + 캘린더·멤버 진입 블록 아래 채널 · 그룹과 다이렉트 메시지 아코디언에 집중합니다.
 */
export function RoomListPane({
  branding,
  rooms,
  orgSummary = null,
  loading,
  selectedRoomId,
  onSelectRoom,
  onOpenNewRoom,
}: RoomListPaneProps) {
  const [channelsOpen, setChannelsOpen] = useState(
    () => getHostStorageItem(CHANNELS_EXPANDED_KEY) !== "0",
  );
  const [dmsOpen, setDmsOpen] = useState(
    () => getHostStorageItem(DMS_EXPANDED_KEY) !== "0",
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

  const orgSubtitle = orgSummary
    ? `멤버 ${orgSummary.memberCount} · 에이전트 ${orgSummary.agentCount} · 팀 ${orgSummary.teamCount}`
    : "멤버 · 에이전트 · 팀";

  return (
    <section
      className="md:hidden w-full min-h-dvh bg-surface flex flex-col"
      aria-label="워크스페이스 홈"
    >
      <header className="cowork-mobile-bar">
        <div className="cowork-mobile-bar-left gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-[8px] bg-brand text-brand-on-loud inline-flex items-center justify-center shrink-0 overflow-hidden">
            {branding.hasCustomLogo ? (
              <img
                src={resolveHostAssetUrl(branding.logoUrl)}
                alt=""
                className="w-5 h-5 object-contain"
              />
            ) : (
              <DefaultWorkspaceMark />
            )}
          </span>
          <h1 className="text-[19px] font-semibold tracking-[-0.025em] text-normal m-0 truncate">
            {branding.name}
          </h1>
        </div>
        <div className="cowork-mobile-bar-right">
          <button
            type="button"
            className="cowork-liquid-primary-pill !w-9 !h-9 !p-0"
            aria-label="새 채널 또는 대화 시작"
            onClick={() => onOpenNewRoom("dm")}
          >
            <Icon name="plus" size={18} />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto pt-[64px] pb-[calc(96px+env(safe-area-inset-bottom,0px))]">
        {/* 상단 워크스페이스 메뉴 (캘린더 · 멤버) */}
        <div className="mx-4 mb-4 rounded-[12px] bg-surface-lowered overflow-hidden divide-y divide-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_70%,transparent)]">
          <Link
            to="/calendar"
            className="px-3.5 py-3 active:bg-neutral-normal flex items-center gap-3 transition-colors"
          >
            <span className="w-8 h-8 rounded-[8px] bg-surface inline-flex items-center justify-center text-normal shrink-0">
              <Icon name="calendar" variant="duotone" size={17} />
            </span>
            <span className="min-w-0 flex-1 flex flex-col">
              <span className="text-[14.5px] leading-5 font-semibold text-normal">
                캘린더
              </span>
              <span className="text-[12px] leading-4 text-quiet truncate">
                워크스페이스 · 팀 · 내 일정
              </span>
            </span>
            <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
          </Link>

          <Link
            to="/org"
            className="px-3.5 py-3 active:bg-neutral-normal flex items-center gap-3 transition-colors"
          >
            <span className="w-8 h-8 rounded-[8px] bg-surface inline-flex items-center justify-center text-normal shrink-0">
              <Icon name="sticker-smile-square" variant="duotone" size={17} />
            </span>
            <span className="min-w-0 flex-1 flex flex-col">
              <span className="text-[14.5px] leading-5 font-semibold text-normal">
                멤버
              </span>
              <span className="text-[12px] leading-4 text-quiet truncate tabular-nums">
                {orgSubtitle}
              </span>
            </span>
            <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
          </Link>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <Spinner size="s" label="워크스페이스 불러오는 중" />
          </div>
        ) : channelGroupRooms.length === 0 && dmRooms.length === 0 ? (
          <div className="px-5 py-10">
            <CoworkEmptyState
              size="m"
              kind="empty"
              title="아직 대화가 없어요"
              description="오른쪽 위 + 버튼으로 첫 채널이나 다이렉트 메시지를 시작해 보세요."
              actions={
                <button
                  type="button"
                  className="cowork-btn-secondary h-8"
                  onClick={() => onOpenNewRoom("channel")}
                >
                  새 대화 시작
                </button>
              }
            />
          </div>
        ) : (
          <div className="flex flex-col">
            {/* 채널 · 그룹 아코디언 */}
            <div className="flex items-center justify-between h-8 px-4 mb-0.5">
              <button
                type="button"
                aria-expanded={channelsOpen}
                className="cowork-sb-acc-btn inline-flex items-center gap-1.5 min-w-0 py-1 px-0 text-[12px] font-semibold tracking-[0.01em] text-quiet"
                onClick={toggleChannels}
              >
                <Icon name="chevron-down" size={13} className="cowork-sb-chev shrink-0" />
                <span>채널</span>
                {!channelsOpen && channelUnreadSum > 0 ? (
                  <span className="ml-1 min-w-[18px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                    {channelUnreadSum > 99 ? "99+" : channelUnreadSum}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active transition-colors cursor-pointer shrink-0"
                aria-label="채널 또는 그룹 만들기"
                onClick={() => onOpenNewRoom("channel")}
              >
                <Icon name="add-circle" size={16} />
              </button>
            </div>

            {channelsOpen ? (
              <div className="flex flex-col">
                {channelGroupRooms.length === 0 ? (
                  <button
                    type="button"
                    className="min-h-[46px] px-4 py-2 flex items-center gap-3 text-[13.5px] text-quiet hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer"
                    onClick={() => onOpenNewRoom("channel")}
                  >
                    <span className="w-8 h-8 rounded-[8px] bg-surface-lowered inline-flex items-center justify-center shrink-0">
                      <Icon name="hashtag" size={16} />
                    </span>
                    <span className="truncate">첫 채널 만들기</span>
                  </button>
                ) : (
                  channelGroupRooms.map((room) => {
                    const selected = room.id === selectedRoomId;
                    const pref = resolveRoomPref(room);
                    const roomType = pref.roomType ?? "channel_public";
                    const hasUnread = room.unreadCount > 0 && pref.notifyMode !== "mute";
                    return (
                      <button
                        key={room.id}
                        type="button"
                        className={`w-full min-h-[46px] px-4 py-2 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                          selected
                            ? "bg-surface-selected"
                            : "hover:bg-surface-hover active:bg-surface-active"
                        }`}
                        onClick={() => onSelectRoom(room.id)}
                      >
                        <span className="w-8 h-8 rounded-[8px] bg-surface-lowered text-normal inline-flex items-center justify-center shrink-0">
                          <Icon
                            name={
                              roomType === "channel_private"
                                ? "lock"
                                : roomType === "group"
                                  ? "users"
                                  : "hashtag"
                            }
                            variant={hasUnread || selected ? "duotone" : "linear"}
                            size={16}
                          />
                        </span>
                        <span
                          className={`min-w-0 flex-1 text-[14.5px] truncate ${
                            hasUnread
                              ? "font-semibold text-normal"
                              : "font-medium text-normal"
                          }`}
                        >
                          {room.title}
                        </span>
                        {hasUnread ? (
                          <span className="min-w-[20px] h-[18px] px-1.5 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums shrink-0">
                            {room.unreadCount > 99 ? "99+" : room.unreadCount}
                          </span>
                        ) : roomType === "group" ? (
                          <span className="text-[11.5px] text-quiet tabular-nums shrink-0">
                            {room.memberCount}명
                          </span>
                        ) : room.lastMessageAt ? (
                          <span className="text-[11px] text-quiet shrink-0">
                            {formatRelativeDate(room.lastMessageAt)}
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            ) : null}

            <div className="mx-4 my-2.5 h-px bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_80%,transparent)]" />

            {/* 다이렉트 메시지 아코디언 */}
            <div className="flex items-center justify-between h-8 px-4 mb-0.5">
              <button
                type="button"
                aria-expanded={dmsOpen}
                className="cowork-sb-acc-btn inline-flex items-center gap-1.5 min-w-0 py-1 px-0 text-[12px] font-semibold tracking-[0.01em] text-quiet"
                onClick={toggleDms}
              >
                <Icon name="chevron-down" size={13} className="cowork-sb-chev shrink-0" />
                <span>DM · 에이전트</span>
                {!dmsOpen && dmUnreadSum > 0 ? (
                  <span className="ml-1 min-w-[18px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                    {dmUnreadSum > 99 ? "99+" : dmUnreadSum}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active transition-colors cursor-pointer shrink-0"
                aria-label="새 메시지 시작"
                onClick={() => onOpenNewRoom("dm")}
              >
                <Icon name="add-circle" size={16} />
              </button>
            </div>

            {dmsOpen ? (
              <div className="flex flex-col">
                {dmRooms.length === 0 ? (
                  <button
                    type="button"
                    className="min-h-[52px] px-4 py-2.5 flex items-center gap-3 text-[13.5px] text-quiet hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer"
                    onClick={() => onOpenNewRoom("dm")}
                  >
                    <span className="w-[38px] h-[38px] rounded-full bg-surface-lowered inline-flex items-center justify-center shrink-0">
                      <Icon name="chat-round" size={17} />
                    </span>
                    <span className="truncate">새 메시지 시작</span>
                  </button>
                ) : (
                  dmRooms.map((room) => {
                    const selected = room.id === selectedRoomId;
                    const isAgent = room.kind === "bot_dm";
                    const pref = resolveRoomPref(room);
                    const hasUnread = room.unreadCount > 0 && pref.notifyMode !== "mute";
                    return (
                      <button
                        key={room.id}
                        type="button"
                        className={`w-full min-h-[56px] px-4 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                          selected
                            ? "bg-surface-selected"
                            : "hover:bg-surface-hover active:bg-surface-active"
                        }`}
                        onClick={() => onSelectRoom(room.id)}
                      >
                        {isAgent ? (
                          <BotAvatar
                            shape={room.avatarShape}
                            color={room.avatarColor}
                            avatarStyle={room.avatarStyle}
                            avatarUrl={room.avatarUrl}
                            dominantColor={room.avatarDominantColor}
                            size="s"
                            className="!w-[38px] !h-[38px] !rounded-[10px]"
                          />
                        ) : (
                          <UserAvatar
                            seed={room.peerUserId ?? room.title}
                            member={room.avatarShape}
                            avatarStyle={room.avatarStyle}
                            bgColor={room.avatarColor}
                            avatarUrl={room.avatarUrl}
                            dominantColor={room.avatarDominantColor}
                            size={38}
                            presenceColor="var(--hkui-sys-color-success-fill-loud)"
                            presenceBorderColor="var(--hkui-sys-color-surface-default)"
                          />
                        )}

                        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`text-[14.5px] text-normal truncate ${
                                  hasUnread ? "font-semibold" : "font-medium"
                                }`}
                              >
                                {room.title}
                              </span>
                              {isAgent ? (
                                <span className="cowork-ai-tag" aria-label="에이전트">
                                  AI
                                </span>
                              ) : null}
                            </span>
                            {room.lastMessageAt ? (
                              <span className="text-[11px] text-quiet shrink-0">
                                {formatRelativeDate(room.lastMessageAt)}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] text-quiet truncate">
                              {room.lastMessagePreview ||
                                (isAgent
                                  ? "질문하거나 작업을 맡겨 보세요"
                                  : "대화를 시작해 보세요")}
                            </span>
                            {hasUnread ? (
                              <span className="min-w-[20px] h-[18px] px-1.5 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums shrink-0">
                                {room.unreadCount > 99 ? "99+" : room.unreadCount}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
