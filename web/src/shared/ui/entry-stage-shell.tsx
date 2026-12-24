import { useEffect, useRef, type ReactNode } from "react";
import type { PublicBrandingView } from "@/shared/api/types";

const BAYER_8X8: readonly (readonly number[])[] = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

const GRAPHITE_PALETTE: readonly (readonly [number, number, number])[] = [
  [20, 22, 27],
  [46, 49, 58],
  [86, 90, 102],
  [134, 138, 150],
  [184, 188, 198],
  [224, 226, 232],
  [244, 244, 245],
];

function drawBayerArtwork(canvas: HTMLCanvasElement, variant: "desktop" | "mobile") {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const cell = 2;

  for (let py = 0; py < h; py += cell) {
    const ny = py / h;
    for (let px = 0; px < w; px += cell) {
      const nx = px / w;
      let lum = 0.88 - ny * 0.45 + Math.sin(nx * 2.2) * 0.06;

      if (variant === "desktop") {
        const dx = (nx - 0.34) * (w / h);
        const dy = ny - 0.28;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.14) lum += (0.14 - dist) * 2.1;

        const archDist = Math.abs(nx - 0.66);
        if (archDist < 0.16 && ny > 0.3 && ny < 0.68) {
          const topCurve = 0.3 + archDist * archDist * 2.8;
          if (ny > topCurve) lum -= 0.16;
        }

        const ridge1 = 0.5 + Math.sin(nx * 4.2 + 0.6) * 0.06 + Math.cos(nx * 2.1) * 0.03;
        if (ny > ridge1) lum -= 0.18;

        const ridge2 = 0.64 + Math.sin(nx * 3.4 + 2.4) * 0.07;
        if (ny > ridge2) lum -= 0.22;

        const ridge3 = 0.79 + Math.cos(nx * 2.8 + 0.8) * 0.05;
        if (ny > ridge3) lum -= 0.2;
      } else {
        const dx = (nx - 0.3) * (w / h);
        const dy = ny - 0.34;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.22) lum += (0.22 - dist) * 1.9;

        const archDist = Math.abs(nx - 0.68);
        if (archDist < 0.14 && ny > 0.24 && ny < 0.85) {
          const topCurve = 0.24 + archDist * archDist * 4.2;
          if (ny > topCurve) lum -= 0.16;
        }

        if (ny > 0.48 + Math.sin(nx * 4.2 + 0.6) * 0.09) lum -= 0.17;
        if (ny > 0.67 + Math.sin(nx * 3.4 + 2.4) * 0.08) lum -= 0.22;
        if (ny > 0.84 + Math.cos(nx * 2.8 + 0.8) * 0.06) lum -= 0.18;
      }

      lum = Math.max(0.02, Math.min(0.98, lum));
      const bx = (px / cell) & 7;
      const by = (py / cell) & 7;
      const row = BAYER_8X8[by] ?? BAYER_8X8[0]!;
      const threshold = ((row[bx] ?? 0) + 0.5) / 64.0;
      const scaled = lum * (GRAPHITE_PALETTE.length - 1);
      const idxLow = Math.floor(scaled);
      const frac = scaled - idxLow;
      const idx = Math.min(GRAPHITE_PALETTE.length - 1, frac > threshold ? idxLow + 1 : idxLow);
      const rgb = GRAPHITE_PALETTE[idx] ?? GRAPHITE_PALETTE[0]!;

      for (let oy = 0; oy < cell && py + oy < h; oy++) {
        for (let ox = 0; ox < cell && px + ox < w; ox++) {
          const off = ((py + oy) * w + (px + ox)) * 4;
          data[off] = rgb[0];
          data[off + 1] = rgb[1];
          data[off + 2] = rgb[2];
          data[off + 3] = 255;
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
}

function drawBackdropBlur(canvas: HTMLCanvasElement) {
  canvas.width = 64;
  canvas.height = 45;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#EBEBED";
  ctx.fillRect(0, 0, 64, 45);

  ctx.fillStyle = "#D4D6DE";
  ctx.beginPath();
  ctx.arc(16, 14, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#E4E5EC";
  ctx.beginPath();
  ctx.arc(50, 32, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#C0C3CE";
  ctx.beginPath();
  ctx.arc(28, 36, 14, 0, Math.PI * 2);
  ctx.fill();
}

export interface CoopEntryBrandMarkProps {
  branding?: Pick<PublicBrandingView, "hasCustomLogo" | "logoUrl" | "name">;
  useWorkspaceLogo?: boolean;
  size?: number;
}

/**
 * Row 1 진입 화면 푸터용 브랜드 마크.
 * 커스텀 로고가 있을 때만 워크스페이스 이미지를 쓰고, 기본값은 Co-op 2-사각형 기하학 심볼을 렌더링합니다.
 */
export function CoopEntryBrandMark({
  branding,
  useWorkspaceLogo = true,
  size = 20,
}: CoopEntryBrandMarkProps) {
  if (useWorkspaceLogo && branding?.hasCustomLogo) {
    return (
      <img
        src={branding.logoUrl}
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
 * - 데스크톱: 블러 그라파이트 배경 + 920px 18px 둥근 플로팅 카드(1.05fr Ordered Bayer 8×8 디더 | 1fr 폼).
 * - 모바일: 상단 디더 배너 + 20px 상단 라운드 시트.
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
  const desktopArtRef = useRef<HTMLCanvasElement>(null);
  const mobileArtRef = useRef<HTMLCanvasElement>(null);
  const bgBlurRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (desktopArtRef.current) drawBayerArtwork(desktopArtRef.current, "desktop");
    if (mobileArtRef.current) drawBayerArtwork(mobileArtRef.current, "mobile");
    if (bgBlurRef.current) drawBackdropBlur(bgBlurRef.current);
  }, [mobileBannerHeight]);

  const mobileCanvasHeight =
    mobileBannerHeight === 256 ? 260 : mobileBannerHeight === 188 ? 196 : 160;
  const mobileBannerHeightClass =
    mobileBannerHeight === 256
      ? "h-[256px]"
      : mobileBannerHeight === 188
        ? "h-[188px]"
        : "h-[152px]";

  return (
    <main className="min-h-[100dvh] w-full bg-surface md:bg-transparent">
      {/* 데스크톱: 블러 그라파이트 배경 + 920px 중앙 분할 카드 */}
      <div className="hidden md:flex coop-entry-backdrop items-center justify-center p-6">
        <canvas ref={bgBlurRef} className="coop-entry-backdrop-blur" aria-hidden="true" />
        <section
          aria-label={ariaLabel}
          data-tall={tall ? "" : undefined}
          className="coop-entry-card"
        >
          <div className="relative min-h-full bg-surface-lowered overflow-hidden flex items-stretch">
            <canvas
              ref={desktopArtRef}
              width={320}
              height={460}
              className="w-full h-full object-cover coop-dither-canvas block"
              aria-hidden="true"
            />
          </div>

          <div className="coop-entry-form-pane px-8 py-8 flex flex-col justify-between gap-6">
            <div className={`flex flex-col gap-6 ${centerContent ? "my-auto" : ""}`}>
              {children}
            </div>
            <footer className="flex items-center justify-between gap-3 pt-4">{footer}</footer>
          </div>
        </section>
      </div>

      {/* 모바일: 상단 디더 배너 + 하단 20px 라운드 시트 */}
      <div className="flex md:hidden min-h-[100dvh] w-full bg-surface flex-col">
        <div className={`w-full ${mobileBannerHeightClass} shrink-0 bg-surface-lowered overflow-hidden`}>
          <canvas
            ref={mobileArtRef}
            width={390}
            height={mobileCanvasHeight}
            className="w-full h-full object-cover coop-dither-canvas block"
            aria-hidden="true"
          />
        </div>

        <section
          aria-label={ariaLabel}
          className={`coop-entry-mobile-sheet ${mobileOverlapClass} px-6 pt-7 pb-6 flex flex-col justify-between gap-6`}
        >
          <div className="flex flex-col gap-5">{children}</div>
          <footer className="flex items-center justify-between gap-3 pt-2">{footer}</footer>
        </section>
      </div>
    </main>
  );
}
