import type { ReactNode } from "react";
import { EmptyState } from "@haekii-studio/ui-react";
import type { EmptyStateArtStyle, EmptyStateKind } from "@haekii-studio/ui/assets/empty-state";
import drawingEmpty01 from "@haekii-studio/ui/assets/empty-state/drawing/empty-01.webp";
import drawingSearch01 from "@haekii-studio/ui/assets/empty-state/drawing/search-01.webp";
import drawingNotFound01 from "@haekii-studio/ui/assets/empty-state/drawing/not-found-01.webp";
import drawingError01 from "@haekii-studio/ui/assets/empty-state/drawing/error-01.webp";
import drawingUnselected01 from "@haekii-studio/ui/assets/empty-state/drawing/unselected-01.webp";
import modern3dEmpty01 from "@haekii-studio/ui/assets/empty-state/modern-3d/empty-01.webp";
import modern3dSearch01 from "@haekii-studio/ui/assets/empty-state/modern-3d/search-01.webp";
import modern3dNotFound01 from "@haekii-studio/ui/assets/empty-state/modern-3d/not-found-01.webp";
import modern3dError01 from "@haekii-studio/ui/assets/empty-state/modern-3d/error-01.webp";
import modern3dUnselected01 from "@haekii-studio/ui/assets/empty-state/modern-3d/unselected-01.webp";
import pixelEmpty01 from "@haekii-studio/ui/assets/empty-state/pixel-8bit/empty-01.webp";
import pixelSearch01 from "@haekii-studio/ui/assets/empty-state/pixel-8bit/search-01.webp";
import pixelNotFound01 from "@haekii-studio/ui/assets/empty-state/pixel-8bit/not-found-01.webp";
import pixelError01 from "@haekii-studio/ui/assets/empty-state/pixel-8bit/error-01.webp";
import pixelUnselected01 from "@haekii-studio/ui/assets/empty-state/pixel-8bit/unselected-01.webp";
import { useDenTheme, type DenTheme } from "@/app/providers/theme-store";

const EMPTY_ART_MAP: Record<EmptyStateArtStyle, Record<EmptyStateKind, string>> = {
  drawing: {
    empty: drawingEmpty01,
    search: drawingSearch01,
    "not-found": drawingNotFound01,
    error: drawingError01,
    unselected: drawingUnselected01,
  },
  "modern-3d": {
    empty: modern3dEmpty01,
    search: modern3dSearch01,
    "not-found": modern3dNotFound01,
    error: modern3dError01,
    unselected: modern3dUnselected01,
  },
  "pixel-8bit": {
    empty: pixelEmpty01,
    search: pixelSearch01,
    "not-found": pixelNotFound01,
    error: pixelError01,
    unselected: pixelUnselected01,
  },
};

function artStyleForTheme(theme: DenTheme): EmptyStateArtStyle {
  if (theme === "soft") return "modern-3d";
  if (theme === "retro") return "pixel-8bit";
  return "drawing";
}

export interface DenEmptyStateProps {
  kind?: EmptyStateKind;
  size?: "s" | "m" | "l";
  /** 중첩 컨테이너 내부에서도 페이지 광학 중심(세로 약 42%) 배치를 적용할지 여부 */
  stage?: boolean;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}

/**
 * 현재 Haekii UI 테마(`modern`/`soft`/`retro`)에 어울리는 빈 상태 일러스트를
 * `@haekii-studio/ui/assets/empty-state`에서 자동 매칭해 렌더링합니다.
 */
export function DenEmptyState({
  kind = "empty",
  size = "m",
  stage = false,
  title,
  description,
  actions,
}: DenEmptyStateProps) {
  const { theme } = useDenTheme();
  const art = artStyleForTheme(theme);
  const src = EMPTY_ART_MAP[art][kind];

  return (
    <EmptyState
      size={size}
      art={art}
      className={stage ? "den-empty-stage" : undefined}
      illustration={<img src={src} alt="" width={640} height={427} loading="lazy" />}
      title={title}
      description={description}
      actions={actions}
    />
  );
}
