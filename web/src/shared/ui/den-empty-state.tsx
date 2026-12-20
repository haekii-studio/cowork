import { useEffect, useRef, useState, type ReactNode } from "react";
import { EmptyState } from "@haekii-studio/ui-react";
import type { EmptyStateKind } from "@haekii-studio/ui/assets/empty-state";
import modern3dEmpty01 from "@haekii-studio/ui/assets/empty-state/modern-3d/empty-01.webp";
import modern3dSearch01 from "@haekii-studio/ui/assets/empty-state/modern-3d/search-01.webp";
import modern3dNotFound01 from "@haekii-studio/ui/assets/empty-state/modern-3d/not-found-01.webp";
import modern3dError01 from "@haekii-studio/ui/assets/empty-state/modern-3d/error-01.webp";
import modern3dUnselected01 from "@haekii-studio/ui/assets/empty-state/modern-3d/unselected-01.webp";
import { isImageKnownLoaded, markImageLoaded } from "@/shared/lib/image-cache";

const EMPTY_ART_MAP: Record<EmptyStateKind, string> = {
  empty: modern3dEmpty01,
  search: modern3dSearch01,
  "not-found": modern3dNotFound01,
  error: modern3dError01,
  unselected: modern3dUnselected01,
};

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
 * Den 기본 테마(`soft`)에 맞춘 빈 상태 일러스트를 렌더링합니다.
 * 캐시 히트 시 즉시 표시하고, 최초 로드 시에만 부드럽게 페이드인합니다.
 */
export function DenEmptyState({
  kind = "empty",
  size = "m",
  stage = false,
  title,
  description,
  actions,
}: DenEmptyStateProps) {
  const src = EMPTY_ART_MAP[kind];
  const imgRef = useRef<HTMLImageElement>(null);
  const [cached] = useState(() => isImageKnownLoaded(src));
  const [loaded, setLoaded] = useState(() => isImageKnownLoaded(src));

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      markImageLoaded(src);
      setLoaded(true);
    }
  }, [src]);

  return (
    <EmptyState
      size={size}
      art="modern-3d"
      className={stage ? "den-empty-stage" : undefined}
      illustration={
        <img
          ref={imgRef}
          src={src}
          alt=""
          width={640}
          height={427}
          decoding="async"
          className="den-smooth-asset-img"
          data-loaded={loaded ? "" : undefined}
          data-cached={cached ? "" : undefined}
          onLoad={() => {
            markImageLoaded(src);
            setLoaded(true);
          }}
        />
      }
      title={title}
      description={description}
      actions={actions}
    />
  );
}
