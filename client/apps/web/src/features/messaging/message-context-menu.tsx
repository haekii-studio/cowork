import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ChatMessageView } from "@/shared/api/types";
import { canNativeWebShare, shareContentViaOs } from "@/shared/platform/web-share";
import { Icon } from "@/shared/ui/icon";

const VIEWPORT_PADDING = 8;

export interface MessageContextMenuProps {
  position: { x: number; y: number };
  message: ChatMessageView;
  isMine: boolean;
  canEdit: boolean;
  bookmarked: boolean;
  onClose: () => void;
  onCopyText: (text: string) => void;
  onReply: () => void;
  onOpenThread: () => void;
  onToggleBookmark: () => void;
  onStartEdit: () => void;
  onDelete: () => void;
}

/** 메시지 행 우클릭 컨텍스트 메뉴 (뷰포트 클램핑 · 포털 렌더링 · 키보드 탐색). */
export function MessageContextMenu({
  position,
  message,
  isMine,
  canEdit,
  bookmarked,
  onClose,
  onCopyText,
  onReply,
  onOpenThread,
  onToggleBookmark,
  onStartEdit,
  onDelete,
}: MessageContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>({
    left: position.x,
    top: position.y,
    ready: false,
  });
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const hasText = message.bodyText.trim().length > 0;

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - rect.width - VIEWPORT_PADDING);
    const maxTop = Math.max(VIEWPORT_PADDING, window.innerHeight - rect.height - VIEWPORT_PADDING);
    setCoords({
      left: Math.min(Math.max(VIEWPORT_PADDING, position.x), maxLeft),
      top: Math.min(Math.max(VIEWPORT_PADDING, position.y), maxTop),
      ready: true,
    });
  }, [position.x, position.y, confirmingDelete]);

  useEffect(() => {
    menuRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = window.setTimeout(() => setConfirmingDelete(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmingDelete]);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!menuRef.current) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        const items = Array.from(
          menuRef.current.querySelectorAll<HTMLButtonElement>("[role='menuitem']:not(:disabled)"),
        );
        if (items.length === 0) return;
        e.preventDefault();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === "Home") {
          items[0]?.focus();
        } else if (e.key === "End") {
          items[items.length - 1]?.focus();
        } else if (e.key === "ArrowDown") {
          items[(activeIdx + 1) % items.length]?.focus();
        } else {
          items[(activeIdx - 1 + items.length) % items.length]?.focus();
        }
      }
    };
    const handleDismiss = () => onClose();

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", handleDismiss, true);
    window.addEventListener("blur", handleDismiss);
    window.addEventListener("resize", handleDismiss);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("scroll", handleDismiss, true);
      window.removeEventListener("blur", handleDismiss);
      window.removeEventListener("resize", handleDismiss);
    };
  }, [onClose]);

  const itemClass =
    "fellow-msg-action-btn w-full h-8 px-2.5 rounded-[7px] hover:bg-surface-hover active:bg-surface-active text-[13px] font-medium text-normal inline-flex items-center gap-2.5 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--hkui-sys-color-focus)]";

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="메시지 메뉴"
      tabIndex={-1}
      className="fixed z-50 min-w-[188px] rounded-[12px] p-1.5 fellow-l2-overlay flex flex-col gap-0.5 select-none focus:outline-none"
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        visibility: coords.ready ? "visible" : "hidden",
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        className={itemClass}
        disabled={!hasText}
        onClick={() => {
          onCopyText(message.bodyText);
          onClose();
        }}
      >
        <Icon name="copy" size={15} className="text-quiet shrink-0" />
        <span>텍스트 복사</span>
      </button>

      {hasText && canNativeWebShare() ? (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            void shareContentViaOs({ text: message.bodyText });
            onClose();
          }}
        >
          <Icon name="external-link" size={15} className="text-quiet shrink-0" />
          <span>외부 앱으로 공유</span>
        </button>
      ) : null}

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          onReply();
          onClose();
        }}
      >
        <Icon name="reply-msg" size={15} className="text-quiet shrink-0" />
        <span>답장하기</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          onOpenThread();
          onClose();
        }}
      >
        <Icon name="reply" size={15} className="text-quiet shrink-0" />
        <span>스레드 시작</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          onToggleBookmark();
          onClose();
        }}
      >
        <Icon
          name="bookmark"
          variant={bookmarked ? "duotone" : "linear"}
          size={15}
          className={bookmarked ? "text-normal shrink-0" : "text-quiet shrink-0"}
        />
        <span>{bookmarked ? "북마크 해제" : "북마크 추가"}</span>
      </button>

      {canEdit ? (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            onStartEdit();
            onClose();
          }}
        >
          <Icon name="edit" size={15} className="text-quiet shrink-0" />
          <span>메시지 수정</span>
        </button>
      ) : null}

      {isMine ? (
        <>
          <div className="my-1 h-px bg-[var(--hkui-sys-color-surface-border)]" role="separator" />
          <button
            type="button"
            role="menuitem"
            className={`fellow-msg-action-btn-danger w-full h-8 px-2.5 rounded-[7px] text-[13px] font-medium inline-flex items-center gap-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--hkui-sys-color-focus)] ${
              confirmingDelete
                ? "bg-danger-quiet text-danger-on-quiet"
                : "hover:bg-danger-quiet text-danger-on-quiet"
            }`}
            onClick={() => {
              if (!confirmingDelete) {
                setConfirmingDelete(true);
                return;
              }
              onDelete();
              onClose();
            }}
          >
            <Icon name="trash" size={15} className="shrink-0" />
            <span>{confirmingDelete ? "삭제 확인 (다시 클릭)" : "메시지 삭제"}</span>
          </button>
        </>
      ) : null}
    </div>,
    document.body,
  );
}
