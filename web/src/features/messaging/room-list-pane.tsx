import { useMemo, useState, type ReactNode } from "react";
import { Avatar, Badge, Button, Spinner, TextField, Tooltip } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import type { ChatRoomSummaryView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";

type RoomFilter = "all" | "team" | "bot";

interface RoomListPaneProps {
  rooms: ReadonlyArray<ChatRoomSummaryView>;
  loading: boolean;
  selectedRoomId: string | null;
  sidebarToggle: ReactNode;
  onSelectRoom: (roomId: string) => void;
  onOpenNewRoom: () => void;
}

export function RoomListPane({
  rooms,
  loading,
  selectedRoomId,
  sidebarToggle,
  onSelectRoom,
  onOpenNewRoom,
}: RoomListPaneProps) {
  const { avatarStyle } = useDenTheme();
  const [filter, setFilter] = useState<RoomFilter>("all");
  const [search, setSearch] = useState("");

  const totalUnread = useMemo(
    () => rooms.reduce((acc, r) => acc + (r.muted ? 0 : r.unreadCount), 0),
    [rooms],
  );

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((r) => {
      if (filter === "bot" && r.kind !== "bot_dm") return false;
      if (filter === "team" && r.kind === "bot_dm") return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) || r.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [rooms, filter, search]);

  return (
    <section className="den-msg-list-pane" aria-label="대화방 목록">
      {/* 모바일 전용 상단 헤더 */}
      <header className="den-msg-mobile-list-bar">
        <div className="den-msg-mobile-list-title-wrap">
          <h1 className="den-msg-mobile-list-title">메시지</h1>
          {totalUnread > 0 ? (
            <Badge color="brand" variant="filled" size="xs" shape="pill">
              {totalUnread > 99 ? "99+" : totalUnread}
            </Badge>
          ) : null}
        </div>
        <Button
          variant="accent"
          color="brand"
          size="s"
          className="den-header-icon-btn den-msg-mobile-fab-btn"
          aria-label="새 대화 시작"
          onClick={onOpenNewRoom}
        >
          <Icon name="plus" size={18} />
        </Button>
      </header>

      {/* 데스크탑 상단 헤더 */}
      <div className="den-msg-pane-head den-msg-desktop-head">
        <div className="den-msg-pane-head-left">
          {sidebarToggle}
          <h1 className="den-msg-pane-title">메시지</h1>
          {totalUnread > 0 ? (
            <Badge color="brand" variant="filled" size="xs" shape="pill">
              {totalUnread > 99 ? "99+" : totalUnread}
            </Badge>
          ) : null}
        </div>
        <Tooltip content="새 대화 (DM · 그룹 · 봇)">
          <Button
            variant="plain"
            size="s"
            className="den-header-icon-btn"
            aria-label="새 대화 시작"
            onClick={onOpenNewRoom}
          >
            <Icon name="plus" size={18} />
          </Button>
        </Tooltip>
      </div>

      <div className="den-msg-list-controls">
        <TextField
          variant="filled"
          size="s"
          aria-label="대화방 검색"
          placeholder="대화방 · 최근 메시지 검색..."
          start={<Icon name="search" size={14} />}
          end={
            search ? (
              <button
                type="button"
                className="den-table-search-clear"
                aria-label="검색어 지우기"
                onClick={() => setSearch("")}
              >
                <Icon name="close" size={13} />
              </button>
            ) : undefined
          }
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="den-pill-filter-rail" role="tablist" aria-label="대화방 필터">
          {(
            [
              { value: "all", label: "전체" },
              { value: "team", label: "팀" },
              { value: "bot", label: "봇" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={filter === opt.value}
              className="den-pill-filter-chip"
              data-active={filter === opt.value ? "" : undefined}
              onClick={() => setFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="den-msg-list-scroll" role="listbox" aria-label="참여 중인 대화방">
        {loading ? (
          <div className="den-inbox-center-state">
            <Spinner size="s" label="대화방 불러오는 중" />
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="den-inbox-center-state">
            <DenEmptyState
              size="s"
              hideIllustration="desktop"
              kind={search.trim() ? "search" : "empty"}
              title={search.trim() ? "일치하는 대화방이 없습니다" : "아직 대화가 없습니다"}
              description="상단 + 버튼으로 팀원이나 봇과 새 대화를 시작해 보세요."
              actions={
                !search.trim() ? (
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    start={<Icon name="plus" size={14} />}
                    onClick={onOpenNewRoom}
                  >
                    새 대화 시작
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          filteredRooms.map((room) => {
            const selected = room.id === selectedRoomId;
            return (
              <button
                key={room.id}
                type="button"
                role="option"
                aria-selected={selected}
                className="den-msg-room-row"
                data-selected={selected ? "" : undefined}
                data-unread={room.unreadCount > 0 ? "" : undefined}
                onClick={() => onSelectRoom(room.id)}
              >
                <span className="den-msg-room-avatar">
                  {room.kind === "bot_dm" ? (
                    <BotAvatar
                      shape={room.avatarShape ?? "cat"}
                      color={room.avatarColor ?? "emerald"}
                      avatarUrl={room.avatarUrl}
                      size="s"
                    />
                  ) : room.kind === "group" ? (
                    <span className="den-msg-group-badge" aria-hidden="true">
                      <Icon name="users" variant="duotone" size={18} />
                    </span>
                  ) : (
                    <Avatar
                      src={avatarPresetDataUri({
                        style: avatarStyle,
                        seed: room.peerUserId ?? room.title,
                      })}
                      name={room.title}
                      size="s"
                      color="brand"
                    />
                  )}
                </span>

                <span className="den-msg-room-body">
                  <span className="den-msg-room-top">
                    <span className="den-msg-room-title">
                      {room.pinned ? (
                        <Icon name="pin" variant="duotone" size={12} />
                      ) : null}
                      <span className="den-msg-room-title-text">{room.title}</span>
                      {room.kind === "bot_dm" ? (
                        <Badge variant="outlined" size="xs">
                          AI
                        </Badge>
                      ) : room.kind === "group" ? (
                        <span className="den-msg-room-count">{room.memberCount}</span>
                      ) : null}
                    </span>
                    <span className="den-msg-room-time">
                      {formatRelativeDate(room.lastMessageAt)}
                    </span>
                  </span>

                  <span className="den-msg-room-bottom">
                    <span className="den-msg-room-preview">
                      {room.lastMessagePreview ||
                        (room.kind === "bot_dm"
                          ? "회사 지식·일정·업무를 편하게 물어보세요"
                          : "대화를 시작해 보세요")}
                    </span>
                    <span className="den-msg-room-indicators">
                      {room.muted ? (
                        <Icon name="bell-off" size={13} />
                      ) : null}
                      {room.unreadCount > 0 ? (
                        <Badge
                          color={room.muted ? "neutral" : "brand"}
                          variant="filled"
                          size="xs"
                          shape="pill"
                        >
                          {room.unreadCount > 99 ? "99+" : room.unreadCount}
                        </Badge>
                      ) : null}
                    </span>
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
