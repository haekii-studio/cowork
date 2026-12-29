import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { BottomSheet, Popover } from "@haekii-studio/ui-react";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { ProfileCardContent } from "./profile-card-content";
import type { ProfileCardAction, ProfileCardProfile } from "./types";

export interface ProfileCardProps {
  /** 표시할 멤버 또는 에이전트 정보 */
  profile: ProfileCardProfile;
  /** 클릭 트리거 콘텐츠(생략 시 기본 아바타 · 이름 표시) */
  children?: ReactNode;
  /** 데스크톱 Popover 열리는 방향(기본: "bottom") */
  placement?: "bottom" | "top" | "start" | "end";
  /** 추가 액션 버튼 목록 */
  actions?: ReadonlyArray<ProfileCardAction>;
  /** 1:1 대화 시작 단축 콜백(전달 시 '대화 시작' 버튼 자동 표시) */
  onMessage?: () => void;
  /** '대화 시작' 버튼 로딩 상태 */
  messageLoading?: boolean;
  /** '대화 시작' 버튼 문구(기본: "대화 시작") */
  messageLabel?: string;
  /** 상세 프로필/관리 링크 주소 */
  profileHref?: string;
  /** 상세 프로필/관리 이동 콜백 */
  onViewProfile?: () => void;
  /** '프로필 보기' 버튼 문구(기본: "프로필 보기") */
  profileLabel?: string;
  /** 열림/닫힘 상태 변경 알림 */
  onOpenChange?: (open: boolean) => void;
  /** 트리거 버튼 추가 클래스 */
  triggerClassName?: string;
  /** 트리거 버튼 접근성 라벨(미지정 시 "{name} 프로필 보기") */
  triggerLabel?: string;
  /** 비활성화 */
  disabled?: boolean;
}

/**
 * 공용 프로필 카드 트리거(K-1 / PR-1 / PR-1M).
 * - 데스크톱(≥ 768px): Haekii UI `Popover` (`material="solid"`, 블러 없음)
 * - 모바일(≤ 767px): Haekii UI `BottomSheet` (`material="solid"`, 블러 없음)
 * 닫힌 상태에서는 오버레이 DOM을 마운트하지 않아 긴 대화 목록에서도 가볍게 동작합니다.
 */
export function ProfileCard({
  profile,
  children,
  placement = "bottom",
  actions,
  onMessage,
  messageLoading = false,
  messageLabel = "대화 시작",
  profileHref,
  onViewProfile,
  profileLabel = "프로필 보기",
  onOpenChange,
  triggerClassName = "",
  triggerLabel,
  disabled = false,
}: ProfileCardProps) {
  const isMobile = useIsMobile();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const popoverId = `cowork-profile-pop-${uid}`;
  const sheetId = `cowork-profile-sheet-${uid}`;
  const anchorName = `--cowork-pc-${uid}`;

  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const isOpenRef = useRef(false);
  const suppressNextClickRef = useRef(false);

  const setOpenState = useCallback(
    (next: boolean) => {
      if (isOpenRef.current === next) return;
      isOpenRef.current = next;
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  const closeCard = useCallback(() => {
    if (isMobile) {
      const sheet = sheetRef.current;
      if (sheet?.open) sheet.close();
      setOpenState(false);
      return;
    }
    const pop = popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (pop?.matches?.(":popover-open")) {
      pop.hidePopover?.();
    }
    setOpenState(false);
  }, [isMobile, setOpenState]);

  useLayoutEffect(() => {
    if (!open || isMobile) return;
    const pop = popoverRef.current as
      | (HTMLDivElement & { showPopover?: (options?: { source?: HTMLElement }) => void })
      | null;
    if (!pop || pop.matches?.(":popover-open")) return;
    try {
      if (triggerRef.current) {
        pop.showPopover?.({ source: triggerRef.current });
      } else {
        pop.showPopover?.();
      }
    } catch {
      pop.showPopover?.();
    }
  }, [open, isMobile]);

  useEffect(() => {
    if (!open || !isMobile) return;
    const sheet = sheetRef.current;
    if (!sheet || sheet.open) return;
    sheet.showModal();
  }, [open, isMobile]);

  const handlePointerDown = () => {
    if (!isMobile && isOpenRef.current) {
      suppressNextClickRef.current = true;
    }
  };

  const handleTriggerClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (disabled) return;
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      closeCard();
      return;
    }
    if (isOpenRef.current) {
      closeCard();
    } else {
      setOpenState(true);
    }
  };

  const accessibleLabel = triggerLabel ?? `${profile.name} 프로필 보기`;
  const triggerStyle: CSSProperties = {
    anchorName,
  } as CSSProperties;
  const popoverStyle: CSSProperties = {
    positionAnchor: anchorName,
  } as CSSProperties;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={accessibleLabel}
        aria-expanded={open}
        aria-haspopup={isMobile ? "dialog" : "true"}
        aria-controls={open ? (isMobile ? sheetId : popoverId) : undefined}
        style={triggerStyle}
        onPointerDown={handlePointerDown}
        onClick={handleTriggerClick}
        className={`inline-flex items-center text-left bg-transparent border-0 p-0 cursor-pointer rounded-[var(--hkui-sys-radius-selector)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hkui-sys-color-focus)] disabled:cursor-default ${triggerClassName}`}
      >
        {children ?? <span className="font-medium text-normal">{profile.name}</span>}
      </button>

      {open ? (
        isMobile ? (
          <BottomSheet
            id={sheetId}
            ref={sheetRef}
            material="solid"
            label={`${profile.name} 프로필`}
            onClose={() => setOpenState(false)}
          >
            <div className="pt-1 pb-2">
              <ProfileCardContent
                profile={profile}
                compactHeader
                onClose={closeCard}
                actions={actions}
                onMessage={onMessage}
                messageLoading={messageLoading}
                messageLabel={messageLabel}
                profileHref={profileHref}
                onViewProfile={onViewProfile}
                profileLabel={profileLabel}
              />
            </div>
          </BottomSheet>
        ) : (
          <Popover
            id={popoverId}
            ref={popoverRef}
            placement={placement}
            material="solid"
            label={`${profile.name} 프로필`}
            style={popoverStyle}
            className="w-[300px] max-w-[calc(100vw-2rem)]"
            onToggle={(e) => {
              const ev = e.nativeEvent as ToggleEvent;
              if (ev.newState === "closed") {
                setOpenState(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <ProfileCardContent
              profile={profile}
              onClose={undefined}
              actions={actions?.map((action) => ({
                ...action,
                onClick: action.onClick
                  ? () => {
                      action.onClick?.();
                      closeCard();
                    }
                  : undefined,
              }))}
              onMessage={
                onMessage
                  ? () => {
                      closeCard();
                      onMessage();
                    }
                  : undefined
              }
              messageLoading={messageLoading}
              messageLabel={messageLabel}
              profileHref={profileHref}
              onViewProfile={
                onViewProfile
                  ? () => {
                      closeCard();
                      onViewProfile();
                    }
                  : undefined
              }
              profileLabel={profileLabel}
            />
          </Popover>
        )
      ) : null}
    </>
  );
}
