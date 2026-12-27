import type { ReactNode } from "react";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { PublicBrandingView } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { DitherArtwork } from "@/shared/ui/dither-artwork";

export interface CoworkEntryBrandMarkProps {
  branding?: Pick<PublicBrandingView, "hasCustomLogo" | "logoUrl" | "name">;
  useWorkspaceLogo?: boolean;
  size?: number;
}

/**
 * Row 1 진입 화면 푸터용 브랜드 마크.
 * 커스텀 로고가 있을 때만 워크스페이스 이미지를 쓰고, 기본값은 Cowork 2-사각형 기하학 심볼을 렌더링합니다.
 */
export function CoworkEntryBrandMark({
  branding,
  useWorkspaceLogo = true,
  size = 20,
}: CoworkEntryBrandMarkProps) {
  if (useWorkspaceLogo && branding?.hasCustomLogo) {
    return (
      <img
        src={resolveHostAssetUrl(branding.logoUrl)}
        alt=""
        width={size}
        height={size}
        className="w-5 h-5 rounded-[4px] object-contain shrink-0"
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="shrink-0 text-normal"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="11" height="11" rx="3.5" fill="currentColor" />
      <rect
        x="10"
        y="10"
        width="11"
        height="11"
        rx="3.5"
        stroke="currentColor"
        strokeWidth="2"
        fill="var(--hkui-sys-color-surface-default)"
        fillOpacity="0.85"
      />
    </svg>
  );
}

export interface EntryStageShellProps {
  ariaLabel: string;
  tall?: boolean;
  centerContent?: boolean;
  mobileBannerHeight?: 152 | 188 | 256;
  mobileOverlapClass?: "-mt-5" | "-mt-6";
  footer: ReactNode;
  children: ReactNode;
}

/**
 * Row 1 진입 화면(/setup · /invite · /login) 공용 Stitch V2 반응형 셸.
 * 기존 풀컬러 WebGL 디더링 아트워크(/brand/login-art.webp + DitherArtwork)와 블러 배경을 복원해
 * /account/display의 디더링 스타일 및 물결 쉬머 설정과 함께 동작합니다.
 */
export function EntryStageShell({
  ariaLabel,
  tall = false,
  centerContent = false,
  mobileBannerHeight = 152,
  mobileOverlapClass = "-mt-5",
  footer,
  children,
}: EntryStageShellProps) {
  const isMobile = useIsMobile();

  const mobileBannerHeightClass =
    mobileBannerHeight === 256
      ? "h-[clamp(276px,40svh,352px)]"
      : mobileBannerHeight === 188
        ? "h-[clamp(224px,32svh,280px)]"
        : "h-[clamp(192px,26svh,240px)]";

  return (
    <main className="min-h-[calc(100dvh-var(--cowork-titlebar-h,0px))] w-full bg-surface md:bg-transparent">
      {isMobile ? (
        <div className="flex min-h-[calc(100dvh-var(--cowork-titlebar-h,0px))] w-full bg-surface flex-col">
          <div
            className={`cowork-entry-mobile-art ${mobileBannerHeightClass}`}
            aria-hidden="true"
          >
            <DitherArtwork
              src="/brand/login-art.webp"
              dominantColor="#3f86c6"
              pixelSize={2}
              focalX={0.5}
              focalY={0.94}
              fadeBottom
              className="w-full h-full"
            />
          </div>

          <section
            aria-label={ariaLabel}
            className={`cowork-entry-mobile-sheet ${mobileOverlapClass} px-6 pt-2 pb-6 flex flex-col justify-between gap-6`}
          >
            <div className="flex flex-col gap-5">{children}</div>
            <footer className="flex items-center justify-between gap-3 pt-2">{footer}</footer>
          </section>
        </div>
      ) : (
        <div className="cowork-entry-backdrop flex items-center justify-center p-6">
          <div className="cowork-login-backdrop" aria-hidden="true" />
          <div className="cowork-login-scrim" aria-hidden="true" />
          <section
            aria-label={ariaLabel}
            data-tall={tall ? "" : undefined}
            className="cowork-entry-card"
          >
            <div className="cowork-entry-art-pane" aria-hidden="true">
              <DitherArtwork
                src="/brand/login-art.webp"
                dominantColor="#3f86c6"
                pixelSize={2}
                focalX={0.44}
                focalY={0.62}
                fadeRight
                className="w-full h-full"
              />
            </div>

            <div className="cowork-entry-form-pane px-8 py-8 flex flex-col justify-between gap-6">
              <div className={`flex flex-col gap-6 ${centerContent ? "my-auto" : ""}`}>
                {children}
              </div>
              <footer className="flex items-center justify-between gap-3 pt-4">{footer}</footer>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
