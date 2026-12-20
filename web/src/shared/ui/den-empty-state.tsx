import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { EmptyState } from "@haekii-studio/ui-react";
import type { EmptyStateKind } from "@haekii-studio/ui/assets/empty-state";
import ditherEmpty01 from "@/shared/assets/empty-state/empty-01.webp";
import ditherError01 from "@/shared/assets/empty-state/error-01.webp";
import ditherNotFound01 from "@/shared/assets/empty-state/not-found-01.webp";
import ditherSearch01 from "@/shared/assets/empty-state/search-01.webp";
import ditherUnselected01 from "@/shared/assets/empty-state/unselected-01.webp";
import { isImageKnownLoaded, markImageLoaded } from "@/shared/lib/image-cache";

const EMPTY_ART_MAP: Record<EmptyStateKind, string> = {
  empty: ditherEmpty01,
  search: ditherSearch01,
  "not-found": ditherNotFound01,
  error: ditherError01,
  unselected: ditherUnselected01,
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
 * Den 시그니처 풀컬러 베이어 디더링 화풍의 빈 상태 일러스트를 렌더링합니다.
 * 사방 픽셀-도트 페이드로 라이트·다크 배경에 자연스럽게 녹아들며,
 * 캐시 히트 시 즉시 표시하고 최초 로드 시에만 부드럽게 페이드인합니다.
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
  const [prevSrc, setPrevSrc] = useState(src);
  const imgRef = useRef<HTMLImageElement>(null);
  const [cached, setCached] = useState(() => isImageKnownLoaded(src));
  const [loaded, setLoaded] = useState(() => isImageKnownLoaded(src));

  if (src !== prevSrc) {
    const nextCached = isImageKnownLoaded(src);
    setPrevSrc(src);
    setCached(nextCached);
    setLoaded(nextCached);
  }

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      markImageLoaded(src);
      setCached(true);
      setLoaded(true);
    }
  }, [src]);

  return (
    <EmptyState
      size={size}
      art="pixel-8bit"
      className={stage ? "den-empty-stage den-empty-dither" : "den-empty-dither"}
      illustration={
        <img
          ref={imgRef}
          src={src}
          alt=""
          width={720}
          height={480}
          decoding="async"
          className="den-smooth-asset-img den-empty-dither-art"
          data-loaded={loaded ? "" : undefined}
          data-cached={cached ? "" : undefined}
          onLoad={() => {
            const el = imgRef.current;
            const finish = () => {
              markImageLoaded(src);
              setLoaded(true);
            };
            if (el && typeof el.decode === "function") {
              void el.decode().then(finish, finish);
            } else {
              finish();
            }
          }}
        />
      }
      title={title}
      description={description}
      actions={actions}
    />
  );
}
