import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Spinner } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { useAllRoomPrefs } from "./room-prefs-adapter";
import type { ChatRoomSummaryView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";

type RoomFilter = "all" | "channels" | "dm";

interface RoomListPaneProps {
  rooms: ReadonlyArray<ChatRoomSummaryView>;
  loading: boolean;
  selectedRoomId: string | null;
  sidebarToggle?: ReactNode;
  onSelectRoom: (roomId: string) => void;
  onOpenNewRoom: () => void;
}

/**
 * 모바일 /messages 전용 대화방 목록 (데스크톱은 AppShell 좌측 사이드바 단일 소유).
 */
export function RoomListPane({
  rooms,
  loading,
  selectedRoomId,
  onSelectRoom,
  onOpenNewRoom,
}: RoomListPaneProps) {
  const { crew } = useDenTheme();
  const roomPrefs = useAllRoomPrefs();
  const [filter, setFilter] = useState<RoomFilter>("all");
  const [search, setSearch] = useState("");

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((r) => {
      const pref = roomPrefs[r.id];
      if (pref?.hidden || pref?.archived) return false;
      if (filter === "channels" && r.kind !== "group") return false;
      if (filter === "dm" && r.kind === "group") return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [rooms, roomPrefs, filter, search]);

  return (
    <section className="md:hidden w-full min-h-dvh bg-surface flex flex-col" aria-label="대화방 목록">
      <header className="coop-mobile-bar">
        <div className="coop-mobile-bar-left">
          <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-normal m-0 pl-1">
            대화
          </h1>
        </div>
        <div className="coop-mobile-bar-right">
          <button
            type="button"
            className="coop-liquid-primary-pill !w-9 !h-9 !p-0"
            aria-label="새 대화 시작"
            onClick={onOpenNewRoom}
          >
            <Icon name="plus" size={18} />
          </button>
          <Link
            to="/account"
            className="coop-liquid-glass-btn"
            aria-label="내 계정 설정"
          >
            <Icon name="settings" size={16} />
          </Link>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto pt-14 pb-24">
        <div className="px-5 pt-2 pb-3 flex flex-col gap-3">
          <div className="relative">
            <Icon
              name="search"
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="대화방, 메시지 검색"
              className="coop-input pl-9"
            />
          </div>
          <div className="flex items-center gap-1.5" role="tablist" aria-label="대화 필터">
            {(
              [
                { value: "all", label: "전체" },
                { value: "channels", label: "채널 · 그룹" },
                { value: "dm", label: "다이렉트" },
              ] as const
            ).map((opt) => {
              const active = filter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`h-8 px-3 rounded-full text-[12px] font-medium ${
                    active ? "bg-brand text-brand-on-loud" : "bg-surface-lowered text-quiet"
                  }`}
                  onClick={() => setFilter(opt.value)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center">
            <Spinner size="s" label="대화 목록 불러오는 중" />
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="px-5 py-10">
            <DenEmptyState
              size="s"
              kind={search.trim() ? "search" : "empty"}
              title={search.trim() ? "일치하는 대화가 없어요" : "아직 대화가 없어요"}
              description="오른쪽 위 + 버튼으로 채널이나 다이렉트 대화를 시작해 보세요."
              actions={
                !search.trim() ? (
                  <button
                    type="button"
                    className="coop-btn-secondary h-8"
                    onClick={onOpenNewRoom}
                  >
                    새 대화 시작
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="flex flex-col">
            {filteredRooms.map((room, idx) => {
              const selected = room.id === selectedRoomId;
              const isAgent = room.kind === "bot_dm";
              const pref = roomPrefs[room.id];
              const roomType = pref?.roomType ?? "channel_public";
              return (
                <div key={room.id}>
                  {idx > 0 ? <div className="h-px bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_80%,transparent)] ml-[72px] mr-5" /> : null}
                  <button
                    type="button"
                    className={`w-full px-5 py-3 flex items-center gap-3.5 text-left transition-colors ${
                      selected ? "bg-surface-raised" : "active:bg-surface-raised"
                    }`}
                    onClick={() => onSelectRoom(room.id)}
                  >
                    {isAgent ? (
                      <span className="w-[40px] h-[40px] rounded-[10px] bg-surface-lowered border border-surface/80 inline-flex items-center justify-center shrink-0">
                        <BotAvatar
                          shape={room.avatarShape ?? "robot"}
                          color={room.avatarColor ?? "blue"}
                          avatarUrl={room.avatarUrl}
                          size="s"
                          className="!w-8 !h-8"
                        />
                      </span>
                    ) : room.kind === "group" ? (
                      <span className="w-[40px] h-[40px] rounded-[10px] bg-surface-lowered text-normal inline-flex items-center justify-center shrink-0">
                        <Icon
                          name={
                            roomType === "channel_private"
                              ? "lock"
                              : roomType === "group"
                                ? "users"
                                : "hashtag"
                          }
                          variant="duotone"
                          size={19}
                        />
                      </span>
                    ) : (
                      <img
                        src={avatarPresetDataUri({ crew, seed: room.peerUserId ?? room.title })}
                        alt=""
                        className="w-[40px] h-[40px] rounded-full bg-surface-lowered shrink-0 object-cover"
                      />
                    )}

                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[14.5px] font-medium text-normal truncate">
                            {room.title}
                          </span>
                          {isAgent ? (
                            <span className="coop-ai-tag" aria-label="에이전트">
                              AI
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[11px] text-quiet shrink-0">
                          {formatRelativeDate(room.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] text-quiet truncate">
                          {room.lastMessagePreview ||
                            (isAgent
                              ? "질문하거나 예약 작업을 맡겨 보세요"
                              : "대화를 시작해 보세요")}
                        </span>
                        {room.unreadCount > 0 && pref?.notifyMode !== "mute" ? (
                          <span className="min-w-[20px] h-[18px] px-1.5 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums shrink-0">
                            {room.unreadCount > 99 ? "99+" : room.unreadCount}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
