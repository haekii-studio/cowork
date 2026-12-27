import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { UserAvatar } from "@/shared/ui/user-avatar";
import {
  getPendingUpdateSummary,
  installAppUpdate,
  useDesktopUpdaterState,
} from "@/features/updater";
import type { UserView } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { Icon } from "@/shared/ui/icon";
import {
  PRESENCE_META,
  useMyPresence,
  useUpdateMyPresence,
  type PresenceStatus,
} from "./presence-adapter";

const PRESENCE_ORDER: readonly PresenceStatus[] = ["online", "away", "dnd", "offline"];

interface UserDockProps {
  user: UserView;
  unreadCount: number;
  inboxOpen: boolean;
  compact?: boolean;
  onToggleInbox: () => void;
  onLogout: () => Promise<void>;
}

/**
 * 디스코드식 하단 통합 유저 독 (DESIGN.md §4).
 * - 워크스페이스 모드: 레일(56px) + 사이드바(232px) = 288px 단일 평면 인셋 박스 (상단 보더 없음).
 * - 외부 제품 풀블리드 모드(compact): 56px 레일 폭 안으로 세로 압축.
 */
export function UserDock({
  user,
  unreadCount,
  inboxOpen,
  compact = false,
  onToggleInbox,
  onLogout,
}: UserDockProps) {
  const updaterSnapshot = useDesktopUpdaterState();
  const pendingUpdates = getPendingUpdateSummary(updaterSnapshot);
  const presence = useMyPresence();
  const { updatePresence, isPending: isSyncingPresence } = useUpdateMyPresence();
  const isAdmin = isAdminRole(user.role);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [draftMessage, setDraftMessage] = useState(presence.message);
  const zoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (zoneRef.current && !zoneRef.current.contains(ev.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setPopoverOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [popoverOpen]);

  const statusMeta = PRESENCE_META[presence.status];
  const subLabel = presence.message.trim() || statusMeta.label;

  const openPopover = () => {
    if (!popoverOpen) {
      setDraftMessage(presence.message);
    }
    setPopoverOpen((prev) => !prev);
  };

  const renderPopover = () =>
    popoverOpen ? (
      <div
        className={`absolute z-40 w-[272px] rounded-[14px] cowork-l2-overlay p-3 flex flex-col gap-2.5 ${
          compact ? "left-2 bottom-[132px]" : "left-2 bottom-[66px]"
        }`}
        role="dialog"
        aria-label="내 상태 설정"
      >
        <div className="flex items-center justify-between px-1">
          <span className="text-[11.5px] font-semibold text-quiet">내 상태</span>
          {isSyncingPresence ? (
            <span className="inline-flex items-center gap-1 text-[10.5px] text-quiet">
              <span
                className="w-1.5 h-1.5 rounded-full cowork-presence-syncing"
                style={{ backgroundColor: statusMeta.color }}
                aria-hidden="true"
              />
              동기화 중
            </span>
          ) : null}
        </div>
        <div className="flex flex-col gap-0.5 text-[12.5px]">
          {PRESENCE_ORDER.map((status) => {
            const meta = PRESENCE_META[status];
            const selected = presence.status === status;
            return (
              <button
                key={status}
                type="button"
                className={`h-8 px-2 rounded-[7px] flex items-center gap-2 text-left transition-colors ${
                  selected
                    ? "bg-brand-quiet text-normal font-medium"
                    : "text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal"
                }`}
                onClick={() => {
                  if (selected) return;
                  updatePresence({ status });
                }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{meta.label}</span>
                {selected ? (
                  <span className="ml-auto text-normal inline-flex">
                    <Icon name="check-circle" variant="duotone" size={14} />
                  </span>
                ) : meta.hint ? (
                  <span className="ml-auto text-[11px] text-quiet">{meta.hint}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="h-px bg-[var(--hkui-sys-color-surface-border)]" />

        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const nextMessage = draftMessage.trim();
            if (nextMessage !== presence.message) {
              updatePresence({ message: nextMessage });
            }
            setPopoverOpen(false);
          }}
        >
          <label htmlFor="cowork-dock-status-input" className="text-[11px] font-medium text-quiet px-0.5">
            상태 메시지
          </label>
          <input
            id="cowork-dock-status-input"
            type="text"
            value={draftMessage}
            placeholder="예: 집중 작업 중"
            onChange={(e) => setDraftMessage(e.target.value)}
            className="w-full h-8 px-2.5 rounded-[7px] bg-surface-raised border border-surface text-[12px] text-normal focus:outline-none focus:border-brand"
          />
          <div className="flex items-center justify-between text-[11px] text-quiet px-0.5">
            <span>{presence.clearLabel}</span>
            <button type="submit" className="text-normal font-medium hover:underline">
              저장
            </button>
          </div>
        </form>

        <div className="h-px bg-[var(--hkui-sys-color-surface-border)]" />

        <div className="flex flex-col gap-0.5 text-[12.5px]">
          <Link
            to="/account"
            className="h-8 px-2 rounded-[7px] flex items-center gap-2 text-normal hover:bg-surface-hover active:bg-surface-active"
            onClick={() => setPopoverOpen(false)}
          >
            <Icon name="user-id" size={15} className="text-quiet" />
            <span>내 계정 설정</span>
          </Link>
          {pendingUpdates.appDownloaded ? (
            <button
              type="button"
              className="h-8 px-2 rounded-[7px] flex items-center gap-2 text-normal bg-brand-quiet hover:opacity-90 font-medium text-left"
              onClick={() => {
                setPopoverOpen(false);
                void installAppUpdate();
              }}
            >
              <Icon name="download" size={15} />
              <span>재시작하여 업데이트 설치</span>
            </button>
          ) : pendingUpdates.total > 0 ? (
            <Link
              to="/account/updates"
              className="h-8 px-2 rounded-[7px] flex items-center gap-2 text-normal hover:bg-surface-hover active:bg-surface-active"
              onClick={() => setPopoverOpen(false)}
            >
              <Icon name="download" size={15} className="text-quiet" />
              <span>업데이트 가능</span>
              <span className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-brand-on-loud text-[10.5px] font-medium inline-flex items-center justify-center tabular-nums">
                {pendingUpdates.total}
              </span>
            </Link>
          ) : null}
          {isAdmin ? (
            <Link
              to="/admin/branding"
              className="h-8 px-2 rounded-[7px] flex items-center gap-2 text-normal hover:bg-surface-hover active:bg-surface-active"
              onClick={() => setPopoverOpen(false)}
            >
              <Icon name="shield-lock" size={15} className="text-quiet" />
              <span>워크스페이스 관리</span>
            </Link>
          ) : null}
          <button
            type="button"
            className="h-8 px-2 rounded-[7px] flex items-center gap-2 text-danger-on-quiet hover:bg-danger-quiet text-left"
            onClick={() => {
              setPopoverOpen(false);
              void onLogout();
            }}
          >
            <Icon name="logout" size={15} />
            <span>로그아웃</span>
          </button>
        </div>
      </div>
    ) : null;

  if (compact) {
    return (
      <div ref={zoneRef} className="relative">
        {renderPopover()}
        <div className="cowork-ws-dock-compact" aria-label="내 계정 및 빠른 도구 (압축)">
          <button
            type="button"
            className={`relative w-8 h-8 rounded-[7px] inline-flex items-center justify-center transition-colors ${
              inboxOpen
                ? "bg-surface text-normal"
                : "text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal"
            }`}
            aria-label={
              unreadCount > 0 ? `받은함 (읽지 않음 ${unreadCount}건)` : "받은함"
            }
            aria-pressed={inboxOpen}
            title="받은함"
            onClick={onToggleInbox}
          >
            <Icon name="bell" variant={inboxOpen ? "duotone" : "linear"} size={17} />
            {unreadCount > 0 ? (
              <span
                className="absolute top-[6px] right-[6px] w-[6px] h-[6px] rounded-full bg-danger"
                aria-hidden="true"
              />
            ) : null}
          </button>

          <Link
            to="/account"
            className="relative w-8 h-8 rounded-[7px] inline-flex items-center justify-center text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal"
            aria-label={pendingUpdates.total > 0 ? `설정 (업데이트 ${pendingUpdates.total}건)` : "설정"}
            title={pendingUpdates.total > 0 ? `설정 · 업데이트 ${pendingUpdates.total}건` : "설정"}
          >
            <Icon name="settings" size={17} />
            {pendingUpdates.total > 0 ? (
              <span
                className="absolute top-[6px] right-[6px] w-[6px] h-[6px] rounded-full bg-brand"
                aria-hidden="true"
              />
            ) : null}
          </Link>

          <button
            type="button"
            className="relative w-8 h-8 rounded-full inline-flex items-center justify-center hover:ring-2 hover:ring-[var(--hkui-sys-color-surface-hover)] hover:opacity-90 active:opacity-80 transition-[opacity,box-shadow] cursor-pointer"
            aria-label={`${user.displayName} · ${statusMeta.label}`}
            title={`${user.displayName} · ${statusMeta.label}`}
            onClick={openPopover}
          >
          <UserAvatar
            seed={user.id}
            member={user.avatarMember}
            avatarStyle={user.avatarStyle}
            bgColor={user.avatarBgColor}
            avatarUrl={user.avatarUrl}
            dominantColor={user.avatarDominantColor}
            size={28}
            presenceColor={statusMeta.color}
            presenceBorderColor="var(--hkui-sys-color-neutral-fill-quiet)"
          />
          {isSyncingPresence ? (
            <span
              className="absolute top-0 right-0 w-1.5 h-1.5 rounded-full cowork-presence-syncing"
              style={{ backgroundColor: statusMeta.color }}
              aria-label="상태 동기화 중"
            />
          ) : null}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={zoneRef} className="cowork-ws-dock-zone">
      {renderPopover()}
      <div className="cowork-ws-dock-box" aria-label="내 계정 및 빠른 도구">
        <button
          type="button"
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-[7px] py-1 pr-1.5 pl-0 hover:bg-surface-hover active:bg-surface-active transition-colors"
          aria-expanded={popoverOpen}
          aria-haspopup="dialog"
          onClick={openPopover}
        >
          <UserAvatar
            seed={user.id}
            member={user.avatarMember}
            avatarStyle={user.avatarStyle}
            bgColor={user.avatarBgColor}
            avatarUrl={user.avatarUrl}
            dominantColor={user.avatarDominantColor}
            size={32}
            presenceColor={statusMeta.color}
            presenceBorderColor="var(--hkui-sys-color-neutral-fill-quiet)"
          />
          <span className="flex flex-col min-w-0">
            <span className="text-[12.5px] leading-[16px] font-medium text-normal truncate">
              {user.displayName}
            </span>
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] leading-[14px] text-quiet truncate">
                {subLabel}
              </span>
              {isSyncingPresence ? (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0 cowork-presence-syncing"
                  style={{ backgroundColor: statusMeta.color }}
                  title="상태 동기화 중"
                  aria-label="상태 동기화 중"
                />
              ) : null}
            </span>
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            className={`relative w-8 h-8 rounded-[7px] inline-flex items-center justify-center transition-colors ${
              inboxOpen
                ? "bg-surface text-normal"
                : "text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal"
            }`}
            aria-label={
              unreadCount > 0 ? `받은함 (읽지 않음 ${unreadCount}건)` : "받은함"
            }
            aria-pressed={inboxOpen}
            title="받은함"
            onClick={onToggleInbox}
          >
            <Icon name="bell" variant={inboxOpen ? "duotone" : "linear"} size={17} />
            {unreadCount > 0 ? (
              <span
                className="absolute top-[6px] right-[6px] w-[6px] h-[6px] rounded-full bg-danger"
                aria-hidden="true"
              />
            ) : null}
          </button>

          <Link
            to="/account"
            className="relative w-8 h-8 rounded-[7px] inline-flex items-center justify-center text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal"
            aria-label={pendingUpdates.total > 0 ? `설정 (업데이트 ${pendingUpdates.total}건)` : "설정"}
            title={pendingUpdates.total > 0 ? `설정 · 업데이트 ${pendingUpdates.total}건` : "설정"}
          >
            <Icon name="settings" size={17} />
            {pendingUpdates.total > 0 ? (
              <span
                className="absolute top-[6px] right-[6px] w-[6px] h-[6px] rounded-full bg-brand"
                aria-hidden="true"
              />
            ) : null}
          </Link>
        </div>
      </div>
    </div>
  );
}
