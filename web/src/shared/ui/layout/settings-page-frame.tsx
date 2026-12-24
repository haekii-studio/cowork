import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "@/shared/ui/icon";
import type { DenNavPath } from "./nav";

export interface SettingsPageFrameProps {
  title: string;
  mobileTitle?: string;
  description?: string;
  backTo?: DenNavPath;
  headerAction?: ReactNode;
  tabs?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Stitch V2 Centered Fullscreen Settings Shell 내부 표준 페이지 프레임 (DESIGN.md §4).
 * - 데스크톱: 고정 헤더(px-10 pt-9 pb-5, border-b) + 단일 스크롤 본문 + 하단 footer(DirtyActionBar) 슬롯.
 * - 모바일: 56px 투명 플로팅 헤더(원형 ← + 제목 + 우측 액션) + 단일 본문 컨테이너.
 */
export function SettingsPageFrame({
  title,
  mobileTitle,
  description,
  backTo = "/admin",
  headerAction,
  tabs,
  footer,
  children,
}: SettingsPageFrameProps) {
  return (
    <div className="coop-v2-page">
      <header className="hidden md:flex px-10 pt-9 pb-5 shrink-0 flex-col gap-3 border-b border-surface">
        <div className="flex items-start justify-between gap-4 min-w-0">
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.025em] text-normal">
              {title}
            </h1>
            {description ? (
              <p className="text-[13.5px] leading-5 text-quiet break-keep">{description}</p>
            ) : null}
          </div>
          {headerAction ? <div className="flex items-center gap-2 shrink-0">{headerAction}</div> : null}
        </div>
        {tabs ? <div>{tabs}</div> : null}
      </header>

      <header className="coop-mobile-bar md:hidden">
        <div className="coop-mobile-bar-left">
          <Link
            to={backTo}
            aria-label="설정 목록으로"
            className="coop-liquid-glass-btn shrink-0"
          >
            <Icon name="arrow-left" size={17} />
          </Link>
          <h1 className="text-[20px] leading-[26px] font-bold tracking-[-0.025em] text-normal truncate pl-0.5">
            {mobileTitle ?? title}
          </h1>
        </div>
        {headerAction ? <div className="coop-mobile-bar-right">{headerAction}</div> : null}
      </header>

      <div className="flex-1 min-h-0 md:overflow-y-auto px-5 md:px-10 pt-[68px] md:pt-5 pb-28 md:pb-24 flex flex-col gap-6">
        {description ? (
          <p className="md:hidden -mt-1 text-[13px] leading-5 text-quiet break-keep">
            {description}
          </p>
        ) : null}
        {tabs ? <div className="md:hidden">{tabs}</div> : null}
        {children}
      </div>

      {footer}
    </div>
  );
}
